// Đăng ký một ứng dụng đã tạo ở BlockAuth Server lên hợp đồng (cũng làm được từ trang Quản trị của Portal).
//   CLIENT_ID=ba_xxx [APP_OWNER=0x...] [REGISTRY_ADDRESS=0x...] npx hardhat run scripts/register-app.js --network localhost
const hre = require("hardhat");
const { registryAddress } = require("./lib");

async function main() {
  const { ethers, network } = hre;
  const clientId = process.env.CLIENT_ID;
  if (!clientId) throw new Error("Set CLIENT_ID (the client_id returned by POST /api/admin/apps)");
  const [signer] = await ethers.getSigners();
  const owner = process.env.APP_OWNER || signer.address;
  const registry = await ethers.getContractAt("BlockAuthRegistry", registryAddress(network.name));
  const appId = ethers.keccak256(ethers.toUtf8Bytes(clientId));
  const [registered] = await registry.getApp(appId);
  if (registered) return console.log(`App ${clientId} (${appId}) is already registered.`);
  await (await registry.registerApp(appId, owner)).wait();
  console.log(`Registered ${clientId} as appId ${appId}, owner ${owner}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
