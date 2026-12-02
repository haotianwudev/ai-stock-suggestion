const { AuthenticationError } = require('apollo-server');
const {
  getNotifications,
  markRead,
  setEmailReplyNotifications,
} = require('../db/notifications');

function requireUser(context) {
  if (!context.user) {
    throw new AuthenticationError('You must be signed in to do that.');
  }
  return context.user;
}

const notificationsResolvers = {
  // Mutations that return a User don't all load this column.
  User: {
    emailReplyNotifications: (u) => u.emailReplyNotifications ?? true,
  },

  Query: {
    myNotifications: async (parent, { limit }, context) => {
      if (!context.user) return { items: [], unreadCount: 0 };
      return getNotifications(context.user.id, Math.min(Math.max(limit ?? 20, 1), 50));
    },
  },

  Mutation: {
    markNotificationsRead: async (parent, { ids }, context) => {
      const user = requireUser(context);
      await markRead(user.id, ids);
      return true;
    },

    setEmailReplyNotifications: async (parent, { enabled }, context) => {
      const user = requireUser(context);
      await setEmailReplyNotifications(user.id, enabled);
      return true;
    },
  },
};

module.exports = notificationsResolvers;
