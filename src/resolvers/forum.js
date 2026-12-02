const { AuthenticationError, ForbiddenError, UserInputError } = require('apollo-server');
const {
  getCategoryById,
  getCategories,
  getThreads,
  getThreadById,
  getThreadByContent,
  getPostsForThread,
  getPostById,
  getPostOwnerAndThread,
  getThreadLockStatus,
  createThread,
  getOrCreateThreadForContent,
  createPost,
  updatePostBody,
  deletePostById,
} = require('../db/forum');
const { getProfile } = require('../db/auth');
const { notifyOnReply } = require('../notifications');

// Tier 3+ isn't reachable through any self-service flow yet (subscribing only
// gets you to tier 2) -- commenting is intentionally locked to everyone
// except manually-granted tier 9 accounts until a real tier-3 feature ships.
// Site Feedback is exempt: everyone should be able to leave feedback
// regardless of tier, so that category bypasses the check entirely.
const MIN_COMMENT_TIER = 3;
const MIN_MODERATOR_TIER = 8; // Partner (Tier 8) & Head Quant / Admin (Tier 9)
const SITE_FEEDBACK_SLUG = 'site-feedback';

function requireUser(context) {
  if (!context.user) {
    throw new AuthenticationError('You must be signed in to do that.');
  }
  return context.user;
}

async function requireCommentAccess(context, categorySlug) {
  const user = requireUser(context);
  if (categorySlug === SITE_FEEDBACK_SLUG) {
    return user;
  }
  const profile = await getProfile(user.id);
  const tier = profile?.tier ?? 1;
  if (tier < MIN_COMMENT_TIER) {
    throw new ForbiddenError('Commenting is limited to premium members for now.');
  }
  return user;
}

const forumResolvers = {
  Query: {
    forumCategories: async () => getCategories(),

    forumThreads: async (parent, { categorySlug, limit, offset }) =>
      getThreads({ categorySlug, limit, offset }),

    forumThread: async (parent, { id }) => getThreadById(id),

    forumPosts: async (parent, { threadId, limit, offset }) =>
      getPostsForThread(threadId, { limit, offset }),

    articleComments: async (parent, { contentSlug }) =>
      getThreadByContent('article', contentSlug),
  },

  Mutation: {
    createForumThread: async (parent, { categoryId, title, body }, context) => {
      const category = await getCategoryById(categoryId);
      const user = await requireCommentAccess(context, category?.slug);
      const threadId = await createThread({ categoryId, title, authorId: user.id });
      await createPost({ threadId, parentPostId: null, authorId: user.id, body });
      return getThreadById(threadId);
    },

    postComment: async (parent, { contentSlug, title, body }, context) => {
      const user = await requireCommentAccess(context, null);
      const threadId = await getOrCreateThreadForContent('article', contentSlug, title, user.id);
      const locked = await getThreadLockStatus(threadId);
      if (locked) {
        throw new ForbiddenError('This discussion is locked.');
      }
      const postId = await createPost({ threadId, parentPostId: null, authorId: user.id, body });
      return getPostById(postId);
    },

    replyToPost: async (parent, { threadId, parentPostId, body }, context) => {
      const thread = await getThreadById(threadId);
      if (!thread) {
        throw new UserInputError('Thread not found.');
      }
      const user = await requireCommentAccess(context, thread.categorySlug);
      if (thread.locked) {
        throw new ForbiddenError('This discussion is locked.');
      }
      // parentPostId is the post being answered. Replies are one level deep,
      // so a reply to a reply is filed under that reply's top-level post --
      // but its author is still the one notified.
      let targetPost = null;
      let rootId = null;
      if (parentPostId) {
        targetPost = await getPostById(parentPostId);
        if (!targetPost || String(targetPost.threadId) !== String(thread.id)) {
          throw new UserInputError('The post you are replying to was not found.');
        }
        rootId = targetPost.parentPostId ?? targetPost.id;
      }
      const postId = await createPost({ threadId, parentPostId: rootId, authorId: user.id, body });
      const post = await getPostById(postId);
      const profile = await getProfile(user.id);
      await notifyOnReply({
        thread,
        post,
        targetPost,
        actor: { id: user.id, displayName: profile?.displayName },
      });
      return post;
    },

    editPost: async (parent, { id, body }, context) => {
      const user = requireUser(context);
      const post = await getPostOwnerAndThread(id);
      if (!post) {
        throw new UserInputError('Post not found.');
      }
      if (post.authorId !== user.id) {
        throw new ForbiddenError("You can't edit someone else's post.");
      }
      return updatePostBody(id, body);
    },

    deletePost: async (parent, { id }, context) => {
      const user = requireUser(context);
      const post = await getPostOwnerAndThread(id);
      if (!post) {
        throw new UserInputError('Post not found.');
      }
      const isOwner = post.authorId === user.id;
      if (!isOwner) {
        const profile = await getProfile(user.id);
        const tier = profile?.tier ?? 1;
        if (tier < MIN_MODERATOR_TIER) {
          throw new ForbiddenError("You don't have permission to delete this post.");
        }
      }
      await deletePostById(id);
      return true;
    },
  },
};

module.exports = forumResolvers;
