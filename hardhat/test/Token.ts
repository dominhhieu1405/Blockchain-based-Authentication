import { expect } from "chai";
import { network } from "hardhat";

describe("Kiểm thử hợp đồng Token", function () {
  // Hàm khởi tạo hợp đồng cho mỗi bài test trên Hardhat v3
  async function deployTokenFixture() {
    const { ethers } = await network.connect();
    const [owner, acc1, acc2] = await ethers.getSigners();
    const TokenFactory = await ethers.getContractFactory("Token");
    const token = await TokenFactory.deploy();
    await token.waitForDeployment();

    return { token, owner, acc1, acc2 };
  }

  describe("Khởi tạo (Deployment)", function () {
    it("Thiết lập đúng chủ sở hữu và gán toàn bộ tổng cung cho owner", async function () {
      const { token, owner } = await deployTokenFixture();
      expect(await token.owner()).to.equal(owner.address);

      const ownerBal = await token.balanceOf(owner.address);
      expect(await token.totalSupply()).to.equal(ownerBal);
    });
  });

  describe("Giao dịch (Transactions)", function () {
    it("Chuyển token thành công giữa các ví và phát sự kiện Transfer", async function () {
      const { token, owner, acc1, acc2 } = await deployTokenFixture();

      // Chuyển 50 token từ owner sang acc1
      await expect(token.transfer(acc1.address, 50n))
        .to.emit(token, "Transfer")
        .withArgs(owner.address, acc1.address, 50n);
      expect(await token.balanceOf(acc1.address)).to.equal(50n);

      // Chuyển tiếp 20 token từ acc1 sang acc2
      await expect(token.connect(acc1).transfer(acc2.address, 20n))
        .to.emit(token, "Transfer")
        .withArgs(acc1.address, acc2.address, 20n);
      expect(await token.balanceOf(acc2.address)).to.equal(20n);
      expect(await token.balanceOf(acc1.address)).to.equal(30n);
    });

    it("Từ chối giao dịch nếu tài khoản gửi không đủ số dư", async function () {
      const { token, owner, acc1 } = await deployTokenFixture();
      const initialOwnerBal = await token.balanceOf(owner.address);

      // acc1 đang có 0 token, cố gửi 10 token sẽ bị revert
      await expect(
        token.connect(acc1).transfer(owner.address, 10n)
      ).to.be.revertedWith("So du token khong du");

      expect(await token.balanceOf(owner.address)).to.equal(initialOwnerBal);
    });
  });
});