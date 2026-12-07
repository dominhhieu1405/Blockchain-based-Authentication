import { network } from "hardhat";

async function main() {
  const { ethers } = await network.getOrCreate();
  const [deployer, acc1] = await ethers.getSigners();

  console.log("Trien khai hop dong bang vi Owner:", deployer.address);
  console.log("Dia chi vi Account #1 (dung de test nhan token):", acc1.address);

  const TokenFactory = await ethers.getContractFactory("Token");
  const token = await TokenFactory.deploy();
  await token.waitForDeployment();

  const contractAddress = await token.getAddress();
  console.log("=========================================");
  console.log("Dia chi Token Contract:", contractAddress);
  console.log("=========================================");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});