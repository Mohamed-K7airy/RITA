export const userRoom = (userId) => `user:${String(userId)}`;
export const sessionRoom = (sessionId) => `session:${String(sessionId)}`;
export const orgRoom = (organizationId) => `org:${String(organizationId)}`;
export const conversationRoom = (organizationId, conversationId) =>
  `org:${String(organizationId)}:conv:${String(conversationId)}`;
