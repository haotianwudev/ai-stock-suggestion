const { gql } = require('apollo-server');
const stockSchema = require('./stock');
const investmentClockSchema = require('./investment-clock');
const volRegimeSchema = require('./vol-regime');
const quantTrendingSchema = require('./quant-trending');
const optionSnapshotSchema = require('./option-snapshot');
const authSchema = require('./auth');
const forumSchema = require('./forum');
const engagementSchema = require('./engagement');
const donationsSchema = require('./donations');
const notificationsSchema = require('./notifications');

// Define base GraphQL schema
const baseTypeDefs = gql`
  type Query {
    hello: String
  }

  type Mutation {
    _empty: Boolean
  }
`;

// Merge schemas
module.exports = [baseTypeDefs, stockSchema, investmentClockSchema, volRegimeSchema, quantTrendingSchema, optionSnapshotSchema, authSchema, forumSchema, engagementSchema, donationsSchema, notificationsSchema];