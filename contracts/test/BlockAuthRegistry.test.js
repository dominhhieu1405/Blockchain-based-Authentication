const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const k = (s) => ethers.keccak256(ethers.toUtf8Bytes(s));
// Máy chủ BlockAuth tính appId = keccak256(client_id) (server/src/eth.js: appIdFor)
const APP = k("ba_demo_shop_client");
const OTHER_APP = k("ba_other_client");

async function deploy() {
  const [admin, alice, bob, owner, stranger] = await ethers.getSigners();
  const Registry = await ethers.getContractFactory("BlockAuthRegistry");
  const registry = await Registry.deploy(admin.address);
  return { registry, admin, alice, bob, owner, stranger };
}

async function deployWithApp() {
  const f = await deploy();
  await f.registry.registerApp(APP, f.owner.address);
  await f.registry.connect(f.alice).registerIdentity();
  return f;
}

describe("BlockAuthRegistry", () => {
  describe("deployment", () => {
    it("grants DEFAULT_ADMIN_ROLE and ADMIN_ROLE to the admin", async () => {
      const { registry, admin, alice } = await loadFixture(deploy);
      expect(await registry.ADMIN_ROLE()).to.equal(k("ADMIN_ROLE"));
      expect(await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
      expect(await registry.hasRole(k("ADMIN_ROLE"), admin.address)).to.equal(true);
      expect(await registry.hasRole(k("ADMIN_ROLE"), alice.address)).to.equal(false);
    });

    it("rejects the zero address as admin", async () => {
      const Registry = await ethers.getContractFactory("BlockAuthRegistry");
      await expect(Registry.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(Registry, "ZeroAddress");
    });

    it("exposes role constants the server understands", async () => {
      const { registry } = await loadFixture(deploy);
      expect(await registry.ROLE_USER()).to.equal(ethers.ZeroHash);
      expect(await registry.ROLE_ADMIN()).to.equal(k("ADMIN"));
      expect(await registry.ROLE_MODERATOR()).to.equal(k("MODERATOR"));
      expect(await registry.ROLE_EDITOR()).to.equal(k("EDITOR"));
    });

    it("matches the ABI the server and portal call", async () => {
      const { registry } = await loadFixture(deploy);
      const sel = (sig) => ethers.id(sig).slice(0, 10);
      for (const sig of [
        "getIdentity(address)", "canLogin(bytes32,address)", "getAppRole(bytes32,address)",
        "hasRole(bytes32,address)", "registerIdentity()", "registerApp(bytes32,address)",
        "setIdentityActive(address,bool)", "setAppRole(bytes32,address,bytes32)",
      ]) {
        expect(registry.interface.getFunction(sig).selector).to.equal(sel(sig));
      }
    });
  });

  describe("identities", () => {
    it("lets a wallet register once and records the time", async () => {
      const { registry, alice } = await loadFixture(deploy);
      expect(await registry.getIdentity(alice.address)).to.deep.equal([false, false, 0n]);
      await expect(registry.connect(alice).registerIdentity()).to.emit(registry, "IdentityRegistered");
      const [registered, active, at] = await registry.getIdentity(alice.address);
      expect(registered).to.equal(true);
      expect(active).to.equal(true);
      expect(at).to.equal(BigInt(await time.latest()));
      expect(await registry.identityCount()).to.equal(1n);
      await expect(registry.connect(alice).registerIdentity())
        .to.be.revertedWithCustomError(registry, "IdentityAlreadyRegistered").withArgs(alice.address);
    });

    it("only ADMIN_ROLE can disable or re-enable an identity", async () => {
      const { registry, admin, alice, stranger } = await loadFixture(deploy);
      await registry.connect(alice).registerIdentity();
      await expect(registry.connect(stranger).setIdentityActive(alice.address, false))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
      await expect(registry.setIdentityActive(alice.address, false))
        .to.emit(registry, "IdentityStatusChanged").withArgs(alice.address, false, admin.address);
      expect((await registry.getIdentity(alice.address))[1]).to.equal(false);
      await registry.setIdentityActive(alice.address, true);
      expect((await registry.getIdentity(alice.address))[1]).to.equal(true);
    });

    it("cannot disable an identity that was never registered", async () => {
      const { registry, bob } = await loadFixture(deploy);
      await expect(registry.setIdentityActive(bob.address, false))
        .to.be.revertedWithCustomError(registry, "IdentityNotRegistered").withArgs(bob.address);
    });

    it("a disabled wallet cannot re-register to unlock itself", async () => {
      const { registry, alice } = await loadFixture(deploy);
      await registry.connect(alice).registerIdentity();
      await registry.setIdentityActive(alice.address, false);
      await expect(registry.connect(alice).registerIdentity()).to.be.revertedWithCustomError(registry, "IdentityAlreadyRegistered");
      expect((await registry.getIdentity(alice.address))[1]).to.equal(false);
    });
  });

  describe("apps", () => {
    it("only ADMIN_ROLE registers apps; no duplicates, zero ids or zero owners", async () => {
      const { registry, admin, owner, stranger } = await loadFixture(deploy);
      await expect(registry.connect(stranger).registerApp(APP, owner.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
      await expect(registry.registerApp(ethers.ZeroHash, owner.address)).to.be.revertedWithCustomError(registry, "InvalidAppId");
      await expect(registry.registerApp(APP, ethers.ZeroAddress)).to.be.revertedWithCustomError(registry, "ZeroAddress");
      await expect(registry.registerApp(APP, owner.address))
        .to.emit(registry, "AppRegistered").withArgs(APP, owner.address, admin.address);
      await expect(registry.registerApp(APP, owner.address))
        .to.be.revertedWithCustomError(registry, "AppAlreadyRegistered").withArgs(APP);
      const [registered, active, appOwner] = await registry.getApp(APP);
      expect([registered, active, appOwner]).to.deep.equal([true, true, owner.address]);
      expect(await registry.appCount()).to.equal(1n);
    });

    it("app owner or ADMIN can manage an app; strangers cannot", async () => {
      const { registry, owner, stranger, alice } = await loadFixture(deployWithApp);
      await expect(registry.connect(stranger).setAppActive(APP, false))
        .to.be.revertedWithCustomError(registry, "NotAppManager").withArgs(APP, stranger.address);
      await expect(registry.connect(stranger).setAppRole(APP, alice.address, k("ADMIN")))
        .to.be.revertedWithCustomError(registry, "NotAppManager");
      await registry.connect(owner).setAppActive(APP, false);
      expect((await registry.getApp(APP))[1]).to.equal(false);
      await registry.setAppActive(APP, true); // ADMIN_ROLE
      expect((await registry.getApp(APP))[1]).to.equal(true);
    });

    it("managing an unknown app reverts", async () => {
      const { registry, alice } = await loadFixture(deploy);
      await expect(registry.setAppRole(OTHER_APP, alice.address, k("ADMIN")))
        .to.be.revertedWithCustomError(registry, "AppNotRegistered").withArgs(OTHER_APP);
    });

    it("ownership can be transferred and the old owner loses control", async () => {
      const { registry, owner, bob, alice } = await loadFixture(deployWithApp);
      await expect(registry.connect(owner).transferAppOwnership(APP, bob.address))
        .to.emit(registry, "AppOwnerChanged").withArgs(APP, owner.address, bob.address);
      await expect(registry.connect(owner).setAppRole(APP, alice.address, k("ADMIN")))
        .to.be.revertedWithCustomError(registry, "NotAppManager");
      await registry.connect(bob).setAppRole(APP, alice.address, k("ADMIN"));
      expect(await registry.getAppRole(APP, alice.address)).to.equal(k("ADMIN"));
    });
  });

  describe("roles and canLogin", () => {
    it("app roles default to USER (0x0) and are per app", async () => {
      const { registry, owner, alice } = await loadFixture(deployWithApp);
      expect(await registry.getAppRole(APP, alice.address)).to.equal(ethers.ZeroHash);
      await expect(registry.connect(owner).setAppRole(APP, alice.address, k("ADMIN")))
        .to.emit(registry, "AppRoleChanged").withArgs(APP, alice.address, k("ADMIN"), owner.address);
      expect(await registry.getAppRole(APP, alice.address)).to.equal(k("ADMIN"));
      expect(await registry.getAppRole(OTHER_APP, alice.address)).to.equal(ethers.ZeroHash);
      await registry.connect(owner).setAppRole(APP, alice.address, ethers.ZeroHash);
      expect(await registry.getAppRole(APP, alice.address)).to.equal(ethers.ZeroHash);
    });

    it("canLogin requires a registered, active identity and a registered, active app", async () => {
      const { registry, owner, alice, bob } = await loadFixture(deployWithApp);
      expect(await registry.canLogin(APP, alice.address)).to.equal(true);
      expect(await registry.canLogin(APP, bob.address)).to.equal(false); // chưa đăng ký danh tính
      expect(await registry.canLogin(OTHER_APP, alice.address)).to.equal(false); // ứng dụng chưa đăng ký

      await registry.setIdentityActive(alice.address, false);
      expect(await registry.canLogin(APP, alice.address)).to.equal(false);
      await registry.setIdentityActive(alice.address, true);

      await registry.connect(owner).setAppActive(APP, false);
      expect(await registry.canLogin(APP, alice.address)).to.equal(false);
      await registry.connect(owner).setAppActive(APP, true);
      expect(await registry.canLogin(APP, alice.address)).to.equal(true);
    });

    it("an app can block one wallet without affecting other apps", async () => {
      const { registry, owner, alice } = await loadFixture(deployWithApp);
      await registry.registerApp(OTHER_APP, owner.address);
      await expect(registry.connect(owner).setAppAccess(APP, alice.address, false))
        .to.emit(registry, "AppAccessChanged").withArgs(APP, alice.address, false, owner.address);
      expect(await registry.canLogin(APP, alice.address)).to.equal(false);
      expect(await registry.canLogin(OTHER_APP, alice.address)).to.equal(true);
      await registry.connect(owner).setAppAccess(APP, alice.address, true);
      expect(await registry.canLogin(APP, alice.address)).to.equal(true);
    });
  });

  describe("administration", () => {
    it("DEFAULT_ADMIN_ROLE can add and remove system admins", async () => {
      const { registry, bob, alice } = await loadFixture(deploy);
      const ADMIN_ROLE = k("ADMIN_ROLE");
      await registry.connect(alice).registerIdentity();
      await registry.grantRole(ADMIN_ROLE, bob.address);
      await registry.connect(bob).setIdentityActive(alice.address, false);
      await registry.revokeRole(ADMIN_ROLE, bob.address);
      await expect(registry.connect(bob).setIdentityActive(alice.address, true))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });

    it("an ADMIN_ROLE holder cannot grant roles (only DEFAULT_ADMIN_ROLE can)", async () => {
      const { registry, bob, stranger } = await loadFixture(deploy);
      await registry.grantRole(k("ADMIN_ROLE"), bob.address);
      await expect(registry.connect(bob).grantRole(k("ADMIN_ROLE"), stranger.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });
});
