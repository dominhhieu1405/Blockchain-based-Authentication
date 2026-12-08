// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title BlockAuthRegistry
 * @notice Nguồn sự thật on-chain của BlockAuth: danh tính ví, trạng thái khóa/mở,
 *         ứng dụng tích hợp và vai trò của từng ví trong từng ứng dụng.
 * @dev    BlockAuth Server chỉ gọi các hàm đọc (eth_call, không tốn gas):
 *           getIdentity(address)               -> (bool registered, bool active, uint64 registeredAt)
 *           canLogin(bytes32 appId, address)   -> bool
 *           getAppRole(bytes32 appId, address) -> bytes32
 *           hasRole(bytes32 role, address)     -> bool  (OpenZeppelin AccessControl)
 *         appId = keccak256(bytes(client_id)) do máy chủ cấp khi admin tạo ứng dụng.
 *         Vai trò theo ứng dụng là bytes32: 0x0 = USER, ROLE_ADMIN = keccak256("ADMIN"), ...
 */
contract BlockAuthRegistry is AccessControl {
    /// @notice Quản trị viên hệ thống BlockAuth (khóa ví, đăng ký ứng dụng).
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");

    /// @notice Các vai trò theo ứng dụng mà máy chủ nhận diện được. 0x0 nghĩa là USER.
    bytes32 public constant ROLE_USER = bytes32(0);
    bytes32 public constant ROLE_ADMIN = keccak256("ADMIN");
    bytes32 public constant ROLE_MODERATOR = keccak256("MODERATOR");
    bytes32 public constant ROLE_EDITOR = keccak256("EDITOR");

    struct Identity {
        bool registered;
        bool active;
        uint64 registeredAt;
    }

    struct App {
        address owner; // address(0) = chưa đăng ký
        bool active;
        uint64 registeredAt;
    }

    mapping(address => Identity) private _identities;
    mapping(bytes32 => App) private _apps;
    mapping(bytes32 => mapping(address => bytes32)) private _appRoles;
    mapping(bytes32 => mapping(address => bool)) private _appBlocked;

    uint256 public identityCount;
    uint256 public appCount;

    event IdentityRegistered(address indexed user, uint64 registeredAt);
    event IdentityStatusChanged(address indexed user, bool active, address indexed by);
    event AppRegistered(bytes32 indexed appId, address indexed owner, address indexed by);
    event AppStatusChanged(bytes32 indexed appId, bool active, address indexed by);
    event AppOwnerChanged(bytes32 indexed appId, address indexed previousOwner, address indexed newOwner);
    event AppRoleChanged(bytes32 indexed appId, address indexed user, bytes32 role, address by);
    event AppAccessChanged(bytes32 indexed appId, address indexed user, bool allowed, address by);

    error IdentityAlreadyRegistered(address user);
    error IdentityNotRegistered(address user);
    error AppAlreadyRegistered(bytes32 appId);
    error AppNotRegistered(bytes32 appId);
    error NotAppManager(bytes32 appId, address account);
    error ZeroAddress();
    error InvalidAppId();

    /// @param admin Ví nhận DEFAULT_ADMIN_ROLE và ADMIN_ROLE.
    constructor(address admin) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ADMIN_ROLE, admin);
    }

    /// @dev Chủ ứng dụng hoặc quản trị viên hệ thống.
    modifier onlyAppManager(bytes32 appId) {
        address owner = _apps[appId].owner;
        if (owner == address(0)) revert AppNotRegistered(appId);
        if (msg.sender != owner && !hasRole(ADMIN_ROLE, msg.sender)) revert NotAppManager(appId, msg.sender);
        _;
    }

    // ------------------------------------------------------------------
    // Danh tính
    // ------------------------------------------------------------------

    /// @notice Ví tự đăng ký danh tính một lần. Sau đó chỉ cần ký thông điệp để đăng nhập.
    function registerIdentity() external {
        Identity storage id = _identities[msg.sender];
        if (id.registered) revert IdentityAlreadyRegistered(msg.sender);
        id.registered = true;
        id.active = true;
        id.registeredAt = uint64(block.timestamp);
        unchecked { identityCount++; }
        emit IdentityRegistered(msg.sender, id.registeredAt);
    }

    /// @notice Khóa (active = false) hoặc mở lại danh tính, ví dụ khi ví bị lộ khóa.
    function setIdentityActive(address user, bool active) external onlyRole(ADMIN_ROLE) {
        Identity storage id = _identities[user];
        if (!id.registered) revert IdentityNotRegistered(user);
        id.active = active;
        emit IdentityStatusChanged(user, active, msg.sender);
    }

    function getIdentity(address user) external view returns (bool registered, bool active, uint64 registeredAt) {
        Identity memory id = _identities[user];
        return (id.registered, id.active, id.registeredAt);
    }

    // ------------------------------------------------------------------
    // Ứng dụng tích hợp
    // ------------------------------------------------------------------

    /// @notice Đăng ký ứng dụng (appId = keccak256(client_id)) để ví được phép đăng nhập vào nó.
    function registerApp(bytes32 appId, address owner) external onlyRole(ADMIN_ROLE) {
        if (appId == bytes32(0)) revert InvalidAppId();
        if (owner == address(0)) revert ZeroAddress();
        App storage app = _apps[appId];
        if (app.owner != address(0)) revert AppAlreadyRegistered(appId);
        app.owner = owner;
        app.active = true;
        app.registeredAt = uint64(block.timestamp);
        unchecked { appCount++; }
        emit AppRegistered(appId, owner, msg.sender);
    }

    function setAppActive(bytes32 appId, bool active) external onlyAppManager(appId) {
        _apps[appId].active = active;
        emit AppStatusChanged(appId, active, msg.sender);
    }

    function transferAppOwnership(bytes32 appId, address newOwner) external onlyAppManager(appId) {
        if (newOwner == address(0)) revert ZeroAddress();
        address previous = _apps[appId].owner;
        _apps[appId].owner = newOwner;
        emit AppOwnerChanged(appId, previous, newOwner);
    }

    function getApp(bytes32 appId) external view returns (bool registered, bool active, address owner, uint64 registeredAt) {
        App memory app = _apps[appId];
        return (app.owner != address(0), app.active, app.owner, app.registeredAt);
    }

    // ------------------------------------------------------------------
    // Vai trò và quyền truy cập theo ứng dụng
    // ------------------------------------------------------------------

    /// @notice Gán vai trò của `user` trong ứng dụng (ROLE_USER = 0x0 để gỡ vai trò).
    function setAppRole(bytes32 appId, address user, bytes32 role) external onlyAppManager(appId) {
        if (user == address(0)) revert ZeroAddress();
        _appRoles[appId][user] = role;
        emit AppRoleChanged(appId, user, role, msg.sender);
    }

    /// @notice Chặn hoặc cho phép lại một ví đăng nhập vào riêng ứng dụng này.
    function setAppAccess(bytes32 appId, address user, bool allowed) external onlyAppManager(appId) {
        if (user == address(0)) revert ZeroAddress();
        _appBlocked[appId][user] = !allowed;
        emit AppAccessChanged(appId, user, allowed, msg.sender);
    }

    function getAppRole(bytes32 appId, address user) external view returns (bytes32) {
        return _appRoles[appId][user];
    }

    /// @notice Ví được đăng nhập vào ứng dụng khi: danh tính đã đăng ký và đang hoạt động,
    ///         ứng dụng đã đăng ký và đang hoạt động, ví không bị ứng dụng chặn.
    function canLogin(bytes32 appId, address user) external view returns (bool) {
        Identity memory id = _identities[user];
        App memory app = _apps[appId];
        return id.registered && id.active && app.owner != address(0) && app.active && !_appBlocked[appId][user];
    }
}
