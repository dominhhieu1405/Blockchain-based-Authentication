// Deploy BlockAuthRegistry rồi in cấu hình cho BlockAuth Server.
//   npx hardhat node                      (cửa sổ 1, chain local 31337)
//   npm run deploy:local                  (cửa sổ 2)
//   npm run deploy:sepolia                (cần DEPLOYER_PRIVATE_KEY trong contracts/.env)
const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");
const { updateServerEnv } = require("./lib");

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error(`No deployer account for network "${network.name}". Set DEPLOYER_PRIVATE_KEY in contracts/.env.`);
  const admin = process.env.ADMIN_ADDRESS || deployer.address;
  if (!ethers.isAddress(admin)) throw new Error("ADMIN_ADDRESS is not a valid address");

  console.log(`Network ${network.name} (chain ${network.config.chainId}), deployer ${deployer.address}`);
  const registry = await ethers.deployContract("BlockAuthRegistry", [admin]);
  await registry.waitForDeployment();
  const address = await registry.getAddress();
  const tx = registry.deploymentTransaction();
  console.log(`BlockAuthRegistry deployed at ${address} (tx ${tx.hash})`);

  const ADMIN_ROLE = await registry.ADMIN_ROLE();
  for (const extra of (process.env.EXTRA_ADMINS || "").split(",").map((s) => s.trim()).filter(Boolean)) {
    if (!ethers.isAddress(extra)) throw new Error(`EXTRA_ADMINS contains an invalid address: ${extra}`);
    if (admin.toLowerCase() !== deployer.address.toLowerCase()) {
      console.warn(`Skipping EXTRA_ADMINS: only ${admin} can grant roles now.`);
      break;
    }
    await (await registry.grantRole(ADMIN_ROLE, extra)).wait();
    console.log(`  granted ADMIN_ROLE to ${extra}`);
  }

  const receipt = await tx.wait();
  const info = {
    network: network.name, chainId: Number(network.config.chainId), address, admin,
    deployer: deployer.address, txHash: tx.hash, blockNumber: receipt.blockNumber, deployedAt: new Date().toISOString(),
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(info, null, 2) + "\n");

  const rpcUrl = network.name === "localhost" || network.name === "hardhat" ? "http://127.0.0.1:8545" : network.config.url;
  const envLines = { CHAIN_ID: String(info.chainId), RPC_URL: rpcUrl, REGISTRY_ADDRESS: address };
  console.log("\nAdd to server/.env:");
  for (const [k, v] of Object.entries(envLines)) console.log(`  ${k}=${v}`);
  if (process.env.WRITE_SERVER_ENV === "1") {
    const file = updateServerEnv(envLines);
    console.log(`(written to ${file})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
