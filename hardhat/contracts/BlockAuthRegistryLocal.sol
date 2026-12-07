// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// Registry phục vụ kiểm thử tích hợp giao diện trên Hardhat local (chain 31337).
contract BlockAuthRegistryLocal {
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    address public admin;

    struct Identity { bool registered; bool active; uint64 registeredAt; }
    struct App { address owner; bool active; }
    mapping(address => Identity) private identities;
    mapping(bytes32 => App) public apps;
    mapping(bytes32 => mapping(address => bytes32)) private roles;

    event IdentityRegistered(address indexed user);
    event IdentityStatusChanged(address indexed user, bool active);
    event AppRegistered(bytes32 indexed appId, address indexed owner);
    event AppStatusChanged(bytes32 indexed appId, bool active);
    event AppRoleGranted(bytes32 indexed appId, address indexed user, bytes32 role);
    event AppRoleRevoked(bytes32 indexed appId, address indexed user);

    error Unauthorized();
    error AlreadyRegistered();
    error InvalidEntry();
    error LocalChainRequired();

    constructor() {
        if (block.chainid != 31337) revert LocalChainRequired();
        admin = msg.sender;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert Unauthorized();
        _;
    }

    modifier appManager(bytes32 appId) {
        address owner = apps[appId].owner;
        if (owner == address(0)) revert InvalidEntry();
        if (msg.sender != admin && msg.sender != owner) revert Unauthorized();
        _;
    }

    function registerIdentity() external {
        if (identities[msg.sender].registered) revert AlreadyRegistered();
        identities[msg.sender] = Identity(true, true, uint64(block.timestamp));
        emit IdentityRegistered(msg.sender);
    }

    function getIdentity(address user) external view returns (bool, bool, uint64) {
        Identity storage identity = identities[user];
        return (identity.registered, identity.active, identity.registeredAt);
    }

    function setIdentityStatus(address user, bool active) external onlyAdmin {
        if (!identities[user].registered) revert InvalidEntry();
        identities[user].active = active;
        emit IdentityStatusChanged(user, active);
    }

    function registerApp(bytes32 appId, address owner) external onlyAdmin {
        if (apps[appId].owner != address(0)) revert AlreadyRegistered();
        if (owner == address(0)) revert InvalidEntry();
        apps[appId] = App(owner, true);
        emit AppRegistered(appId, owner);
    }

    function setAppStatus(bytes32 appId, bool active) external onlyAdmin {
        if (apps[appId].owner == address(0)) revert InvalidEntry();
        apps[appId].active = active;
        emit AppStatusChanged(appId, active);
    }

    function grantAppRole(bytes32 appId, address user, bytes32 role) external appManager(appId) {
        if (!identities[user].registered) revert InvalidEntry();
        roles[appId][user] = role;
        emit AppRoleGranted(appId, user, role);
    }

    function revokeAppRole(bytes32 appId, address user) external appManager(appId) {
        delete roles[appId][user];
        emit AppRoleRevoked(appId, user);
    }

    function getAppRole(bytes32 appId, address user) external view returns (bytes32) {
        return roles[appId][user];
    }

    function hasRole(bytes32 role, address user) external view returns (bool) {
        return user == admin && (role == ADMIN_ROLE || role == bytes32(0));
    }

    function canLogin(bytes32 appId, address user) external view returns (bool) {
        return apps[appId].active && identities[user].active;
    }
}
