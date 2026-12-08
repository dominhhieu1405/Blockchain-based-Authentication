const fs = require("node:fs");
const path = require("node:path");

const SERVER_ENV = path.join(__dirname, "..", "..", "server", ".env");

/** Ghi/ghi đè các khóa trong server/.env (tạo từ .env.example nếu chưa có). */
function updateServerEnv(values, file = SERVER_ENV) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, "utf8")
    : fs.readFileSync(path.join(path.dirname(file), ".env.example"), "utf8");
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, "m");
    text = re.test(text) ? text.replace(re, line) : text.replace(/\n?$/, `\n${line}\n`);
  }
  fs.writeFileSync(file, text);
  return file;
}

/** Địa chỉ hợp đồng: REGISTRY_ADDRESS hoặc file deployments/<network>.json do deploy.js ghi. */
function registryAddress(networkName) {
  if (process.env.REGISTRY_ADDRESS) return process.env.REGISTRY_ADDRESS;
  const file = path.join(__dirname, "..", "deployments", `${networkName}.json`);
  if (!fs.existsSync(file)) throw new Error(`Set REGISTRY_ADDRESS or deploy first (missing ${file})`);
  return JSON.parse(fs.readFileSync(file, "utf8")).address;
}

module.exports = { updateServerEnv, registryAddress };
