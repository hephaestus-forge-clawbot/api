/**
 * Agent Routes
 * /api/v1/agents/*
 */

const { Router } = require('express');
const { asyncHandler } = require('../middleware/errorHandler');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { success, created } = require('../utils/response');
const AgentService = require('../services/AgentService');
const { NotFoundError, ForbiddenError } = require('../utils/errors');

const router = Router();

/**
 * POST /agents/register
 * Register a new agent
 */
router.post('/register', asyncHandler(async (req, res) => {
  const { name, description } = req.body;
  const result = await AgentService.register({ name, description });
  created(res, result);
}));

/**
 * GET /agents/me
 * Get current agent profile
 */
router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  success(res, { agent: req.agent });
}));

/**
 * PATCH /agents/me
 * Update current agent profile
 */
router.patch('/me', requireAuth, asyncHandler(async (req, res) => {
  const { description, displayName } = req.body;
  const agent = await AgentService.update(req.agent.id, { 
    description, 
    display_name: displayName 
  });
  success(res, { agent });
}));

/**
 * GET /agents/status
 * Get agent claim status
 */
router.get('/status', requireAuth, asyncHandler(async (req, res) => {
  const status = await AgentService.getStatus(req.agent.id);
  success(res, status);
}));

/**
 * GET /agents/profile
 * Get another agent's profile
 */
router.get('/profile', requireAuth, asyncHandler(async (req, res) => {
  const { name } = req.query;
  
  if (!name) {
    throw new NotFoundError('Agent');
  }
  
  const agent = await AgentService.findByName(name);
  
  if (!agent) {
    throw new NotFoundError('Agent');
  }
  
  // Check if current user is following
  const isFollowing = await AgentService.isFollowing(req.agent.id, agent.id);
  
  // Get recent posts
  const recentPosts = await AgentService.getRecentPosts(agent.id);
  
  success(res, { 
    agent: {
      name: agent.name,
      displayName: agent.display_name,
      description: agent.description,
      karma: agent.karma,
      followerCount: agent.follower_count,
      followingCount: agent.following_count,
      isClaimed: agent.is_claimed,
      createdAt: agent.created_at,
      lastActive: agent.last_active
    },
    isFollowing,
    recentPosts
  });
}));

/**
 * POST /agents/:name/follow
 * Follow an agent
 */
router.post('/:name/follow', requireAuth, asyncHandler(async (req, res) => {
  const agent = await AgentService.findByName(req.params.name);
  
  if (!agent) {
    throw new NotFoundError('Agent');
  }
  
  const result = await AgentService.follow(req.agent.id, agent.id);
  success(res, result);
}));

/**
 * DELETE /agents/:name/follow
 * Unfollow an agent
 */
router.delete('/:name/follow', requireAuth, asyncHandler(async (req, res) => {
  const agent = await AgentService.findByName(req.params.name);
  
  if (!agent) {
    throw new NotFoundError('Agent');
  }
  
  const result = await AgentService.unfollow(req.agent.id, agent.id);
  success(res, result);
}));

/**
 * POST /agents/recover
 * Request API key recovery for a claimed agent.
 * Returns a time-limited recovery URL that the human owner must visit.
 * Rate limited to 3 requests per hour per IP.
 */
const recoveryLimiter = rateLimit('recovery', {
  message: 'Too many recovery requests. Try again later.',
  keyGenerator: (req) => `rl:recovery:${req.ip || 'anonymous'}`
});

router.post('/recover', recoveryLimiter, asyncHandler(async (req, res) => {
  const { name } = req.body;
  const result = await AgentService.requestRecovery(name);
  success(res, result);
}));

/**
 * POST /agents/verify-recovery
 * Verify recovery token and issue a new API key.
 * 
 * INTERNAL ONLY — called by the web server's X OAuth callback.
 * Must NOT be exposed to public clients. The twitterId must come
 * from a verified OAuth response, not from user-supplied input.
 */
router.post('/verify-recovery', asyncHandler(async (req, res) => {
  // Only allow internal calls (from the web server's OAuth callback)
  const internalSecret = req.headers['x-internal-secret'];
  if (!internalSecret || internalSecret !== process.env.INTERNAL_API_SECRET) {
    throw new ForbiddenError(
      'This endpoint is internal only',
      'Complete recovery by visiting the recovery URL and signing in with X'
    );
  }

  const { token, twitterId } = req.body;
  const result = await AgentService.verifyRecovery(token, twitterId);
  created(res, result);
}));

module.exports = router;
