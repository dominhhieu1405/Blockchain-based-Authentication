// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// Import thư viện hỗ trợ in log debug trên mạng Hardhat (Mục 6)
import "hardhat/console.sol";

contract Token {
    string public name = "My Hardhat Token";
    string public symbol = "MHT";
    uint256 public totalSupply = 1000000;
    address public owner;

    mapping(address => uint256) private userBalances;

    // Sự kiện lưu vết trên chuỗi khối, dùng để kiểm thử và truy xuất lịch sử (Bonus)
    event Transfer(address indexed from, address indexed to, uint256 value);

    constructor() {
        userBalances[msg.sender] = totalSupply;
        owner = msg.sender;
    }

    function transfer(address recipient, uint256 amount) external {
        require(userBalances[msg.sender] >= amount, "So du token khong du");

        // In log ra cửa sổ terminal của Hardhat để kiểm tra luồng chạy (Mục 6)
        console.log(
            "[Debug] Chuyen %s token tu %s sang %s",
            amount,
            msg.sender,
            recipient
        );

        userBalances[msg.sender] -= amount;
        userBalances[recipient] += amount;

        emit Transfer(msg.sender, recipient, amount);
    }

    function balanceOf(address account) external view returns (uint256) {
        return userBalances[account];
    }
}