const stockResolvers = require('./stock');
const investmentClockResolvers = require('./investment-clock');
const volRegimeResolvers = require('./vol-regime');
const quantTrendingResolvers = require('./quant-trending');
const optionSnapshotResolvers = require('./option-snapshot');
const authResolvers = require('./auth');
const forumResolvers = require('./forum');
const engagementResolvers = require('./engagement');
const donationsResolvers = require('./donations');
const notificationsResolvers = require('./notifications');

// Base resolvers
const baseResolvers = {
  Query: {
    hello: () => "Hello, GraphQL World!"
  }
};

// Merge resolvers
module.exports = [baseResolvers, stockResolvers, investmentClockResolvers, volRegimeResolvers, quantTrendingResolvers, optionSnapshotResolvers, authResolvers, forumResolvers, engagementResolvers, donationsResolvers, notificationsResolvers];