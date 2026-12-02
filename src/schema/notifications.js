const { gql } = require('apollo-server');

const notificationsSchema = gql`
  type Notification {
    id: ID!
    type: String!
    threadId: ID!
    postId: ID
    threadTitle: String!
    categorySlug: String
    actorDisplayName: String
    actorAvatarUrl: String
    snippet: String
    createdAt: String!
    read: Boolean!
  }

  type NotificationList {
    items: [Notification!]!
    unreadCount: Int!
  }

  extend type User {
    emailReplyNotifications: Boolean!
  }

  extend type Query {
    myNotifications(limit: Int = 20): NotificationList!
  }

  extend type Mutation {
    "Mark the given notifications read; omit ids to mark all read."
    markNotificationsRead(ids: [ID!]): Boolean!
    setEmailReplyNotifications(enabled: Boolean!): Boolean!
  }
`;

module.exports = notificationsSchema;
