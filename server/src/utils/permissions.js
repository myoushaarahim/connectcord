export const ROLE_RANK = {
  owner: 4,
  admin: 3,
  moderator: 2,
  member: 1,
};

export const getWorkspaceRole = (workspace, userId) => {
  if (!workspace || !userId) return null;
  const uid = String(userId);
  const ownerId = String(workspace.owner?._id || workspace.owner || "");
  if (ownerId === uid) return "owner";

  const isMember = (workspace.members || []).some(
    (m) => String(m?._id || m) === uid
  );
  if (!isMember) return null;

  const entry = (workspace.memberRoles || []).find(
    (r) => String(r?.user?._id || r?.user) === uid
  );
  return entry?.role || "member";
};

export const canManageWorkspace = (role) =>
  role === "owner" || role === "admin";

export const canManageChannels = (role) =>
  role === "owner" || role === "admin";

export const canModerateMessages = (role) =>
  role === "owner" || role === "admin" || role === "moderator";

export const canKickMember = (actorRole, targetRole) => {
  if (!actorRole || !targetRole || targetRole === "owner") return false;
  if (actorRole === "member") return false;
  return (ROLE_RANK[actorRole] || 0) > (ROLE_RANK[targetRole] || 0);
};

export const canAssignRole = (actorRole, targetCurrentRole, nextRole) => {
  if (!["admin", "moderator", "member"].includes(nextRole)) return false;
  if (!actorRole || targetCurrentRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole === "admin") {
    return (
      targetCurrentRole !== "admin" &&
      (nextRole === "moderator" || nextRole === "member")
    );
  }
  return false;
};
