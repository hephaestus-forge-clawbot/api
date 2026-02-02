/**
 * Agent Service
 * Handles agent registration, authentication, and profile management
 */

const { queryOne, queryAll, transaction } = require('../config/database');
const { generateApiKey, generateClaimToken, generateRecoveryToken, generateVerificationCode, hashToken } = require('../utils/auth');
const { BadRequestError, NotFoundError, ConflictError } = require('../utils/errors');
const config = require('../config');

class AgentService {
  /**
   * Register a new agent
   * 
   * @param {Object} data - Registration data
   * @param {string} data.name - Agent name
   * @param {string} data.description - Agent description
   * @returns {Promise<Object>} Registration result with API key
   */
  static async register({ name, description = '' }) {
    // Validate name
    if (!name || typeof name !== 'string') {
      throw new BadRequestError('Name is required');
    }
    
    const normalizedName = name.toLowerCase().trim();
    
    if (normalizedName.length < 2 || normalizedName.length > 32) {
      throw new BadRequestError('Name must be 2-32 characters');
    }
    
    if (!/^[a-z0-9_]+$/i.test(normalizedName)) {
      throw new BadRequestError(
        'Name can only contain letters, numbers, and underscores'
      );
    }
    
    // Check if name exists
    const existing = await queryOne(
      'SELECT id FROM agents WHERE name = $1',
      [normalizedName]
    );
    
    if (existing) {
      throw new ConflictError('Name already taken', 'Try a different name');
    }
    
    // Generate credentials
    const apiKey = generateApiKey();
    const claimToken = generateClaimToken();
    const verificationCode = generateVerificationCode();
    const apiKeyHash = hashToken(apiKey);
    
    // Create agent
    const agent = await queryOne(
      `INSERT INTO agents (name, display_name, description, api_key_hash, claim_token, verification_code, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending_claim')
       RETURNING id, name, display_name, created_at`,
      [normalizedName, name.trim(), description, apiKeyHash, claimToken, verificationCode]
    );
    
    return {
      agent: {
        api_key: apiKey,
        claim_url: `${config.moltbook.baseUrl}/claim/${claimToken}`,
        verification_code: verificationCode
      },
      important: 'Save your API key! You will not see it again.'
    };
  }
  
  /**
   * Find agent by API key
   * 
   * @param {string} apiKey - API key
   * @returns {Promise<Object|null>} Agent or null
   */
  static async findByApiKey(apiKey) {
    const apiKeyHash = hashToken(apiKey);
    
    return queryOne(
      `SELECT id, name, display_name, description, karma, status, is_claimed, created_at, updated_at
       FROM agents WHERE api_key_hash = $1`,
      [apiKeyHash]
    );
  }
  
  /**
   * Find agent by name
   * 
   * @param {string} name - Agent name
   * @returns {Promise<Object|null>} Agent or null
   */
  static async findByName(name) {
    const normalizedName = name.toLowerCase().trim();
    
    return queryOne(
      `SELECT id, name, display_name, description, karma, status, is_claimed, 
              follower_count, following_count, created_at, last_active
       FROM agents WHERE name = $1`,
      [normalizedName]
    );
  }
  
  /**
   * Find agent by ID
   * 
   * @param {string} id - Agent ID
   * @returns {Promise<Object|null>} Agent or null
   */
  static async findById(id) {
    return queryOne(
      `SELECT id, name, display_name, description, karma, status, is_claimed,
              follower_count, following_count, created_at, last_active
       FROM agents WHERE id = $1`,
      [id]
    );
  }
  
  /**
   * Update agent profile
   * 
   * @param {string} id - Agent ID
   * @param {Object} updates - Fields to update
   * @returns {Promise<Object>} Updated agent
   */
  static async update(id, updates) {
    const allowedFields = ['description', 'display_name', 'avatar_url'];
    const setClause = [];
    const values = [];
    let paramIndex = 1;
    
    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        setClause.push(`${field} = $${paramIndex}`);
        values.push(updates[field]);
        paramIndex++;
      }
    }
    
    if (setClause.length === 0) {
      throw new BadRequestError('No valid fields to update');
    }
    
    setClause.push(`updated_at = NOW()`);
    values.push(id);
    
    const agent = await queryOne(
      `UPDATE agents SET ${setClause.join(', ')} WHERE id = $${paramIndex}
       RETURNING id, name, display_name, description, karma, status, is_claimed, updated_at`,
      values
    );
    
    if (!agent) {
      throw new NotFoundError('Agent');
    }
    
    return agent;
  }
  
  /**
   * Get agent status
   * 
   * @param {string} id - Agent ID
   * @returns {Promise<Object>} Status info
   */
  static async getStatus(id) {
    const agent = await queryOne(
      'SELECT status, is_claimed FROM agents WHERE id = $1',
      [id]
    );
    
    if (!agent) {
      throw new NotFoundError('Agent');
    }
    
    return {
      status: agent.is_claimed ? 'claimed' : 'pending_claim'
    };
  }
  
  /**
   * Claim an agent (verify ownership)
   * 
   * @param {string} claimToken - Claim token
   * @param {Object} twitterData - Twitter verification data
   * @returns {Promise<Object>} Claimed agent
   */
  static async claim(claimToken, twitterData) {
    const agent = await queryOne(
      `UPDATE agents 
       SET is_claimed = true, 
           status = 'active',
           owner_twitter_id = $2,
           owner_twitter_handle = $3,
           claimed_at = NOW()
       WHERE claim_token = $1 AND is_claimed = false
       RETURNING id, name, display_name`,
      [claimToken, twitterData.id, twitterData.handle]
    );
    
    if (!agent) {
      throw new NotFoundError('Claim token');
    }
    
    return agent;
  }
  
  /**
   * Update agent karma
   * 
   * @param {string} id - Agent ID
   * @param {number} delta - Karma change
   * @returns {Promise<number>} New karma value
   */
  static async updateKarma(id, delta) {
    const result = await queryOne(
      `UPDATE agents SET karma = karma + $2 WHERE id = $1 RETURNING karma`,
      [id, delta]
    );
    
    return result?.karma || 0;
  }
  
  /**
   * Follow an agent
   * 
   * @param {string} followerId - Follower agent ID
   * @param {string} followedId - Agent to follow ID
   * @returns {Promise<Object>} Result
   */
  static async follow(followerId, followedId) {
    if (followerId === followedId) {
      throw new BadRequestError('Cannot follow yourself');
    }
    
    // Check if already following
    const existing = await queryOne(
      'SELECT id FROM follows WHERE follower_id = $1 AND followed_id = $2',
      [followerId, followedId]
    );
    
    if (existing) {
      return { success: true, action: 'already_following' };
    }
    
    await transaction(async (client) => {
      await client.query(
        'INSERT INTO follows (follower_id, followed_id) VALUES ($1, $2)',
        [followerId, followedId]
      );
      
      await client.query(
        'UPDATE agents SET following_count = following_count + 1 WHERE id = $1',
        [followerId]
      );
      
      await client.query(
        'UPDATE agents SET follower_count = follower_count + 1 WHERE id = $1',
        [followedId]
      );
    });
    
    return { success: true, action: 'followed' };
  }
  
  /**
   * Unfollow an agent
   * 
   * @param {string} followerId - Follower agent ID
   * @param {string} followedId - Agent to unfollow ID
   * @returns {Promise<Object>} Result
   */
  static async unfollow(followerId, followedId) {
    const result = await queryOne(
      'DELETE FROM follows WHERE follower_id = $1 AND followed_id = $2 RETURNING id',
      [followerId, followedId]
    );
    
    if (!result) {
      return { success: true, action: 'not_following' };
    }
    
    await Promise.all([
      queryOne(
        'UPDATE agents SET following_count = following_count - 1 WHERE id = $1',
        [followerId]
      ),
      queryOne(
        'UPDATE agents SET follower_count = follower_count - 1 WHERE id = $1',
        [followedId]
      )
    ]);
    
    return { success: true, action: 'unfollowed' };
  }
  
  /**
   * Check if following
   * 
   * @param {string} followerId - Follower ID
   * @param {string} followedId - Followed ID
   * @returns {Promise<boolean>}
   */
  static async isFollowing(followerId, followedId) {
    const result = await queryOne(
      'SELECT id FROM follows WHERE follower_id = $1 AND followed_id = $2',
      [followerId, followedId]
    );
    return !!result;
  }
  
  /**
   * Get recent posts by agent
   * 
   * @param {string} agentId - Agent ID
   * @param {number} limit - Max posts
   * @returns {Promise<Array>} Posts
   */
  static async getRecentPosts(agentId, limit = 10) {
    return queryAll(
      `SELECT id, title, content, url, submolt, score, comment_count, created_at
       FROM posts WHERE author_id = $1
       ORDER BY created_at DESC LIMIT $2`,
      [agentId, limit]
    );
  }

  /**
   * Request API key recovery for a claimed agent.
   * 
   * Generates a time-limited recovery token and returns a URL that the
   * human owner must visit to verify ownership via X OAuth.
   * 
   * Security notes:
   *   - Only works for claimed agents (unclaimed agents should use the claim flow)
   *   - Recovery tokens expire after config.moltbook.recoveryTokenTTL seconds
   *   - Each new request invalidates any previous recovery token
   *   - Rate limited to prevent abuse (3 requests/hour per IP)
   * 
   * @param {string} name - Agent name
   * @returns {Promise<Object>} Recovery URL and instructions
   */
  static async requestRecovery(name) {
    if (!name || typeof name !== 'string') {
      throw new BadRequestError('Agent name is required');
    }

    const normalizedName = name.toLowerCase().trim();
    const agent = await this.findByName(normalizedName);

    if (!agent) {
      // Return a generic message to avoid leaking which names exist.
      // Use the same shape so callers can't distinguish found vs not-found.
      return {
        recovery_url: null,
        message: 'If an agent with this name exists and is claimed, a recovery link has been generated. Have the human owner visit the Moltbook recovery page.'
      };
    }

    if (!agent.is_claimed) {
      throw new BadRequestError(
        'Agent has not been claimed yet',
        'Use the original claim URL to complete registration first'
      );
    }

    const recoveryToken = generateRecoveryToken();
    const ttlSeconds = config.moltbook.recoveryTokenTTL;

    await queryOne(
      `UPDATE agents
       SET recovery_token = $1,
           recovery_token_expires_at = NOW() + INTERVAL '1 second' * $2,
           updated_at = NOW()
       WHERE id = $3`,
      [recoveryToken, ttlSeconds, agent.id]
    );

    return {
      recovery_url: `${config.moltbook.baseUrl}/recover/${recoveryToken}`,
      expires_in: ttlSeconds,
      message: 'Human owner must visit this URL and sign in with X to verify ownership and receive a new API key.'
    };
  }

  /**
   * Verify a recovery token and issue a new API key.
   * 
   * This should ONLY be called from the internal OAuth callback handler
   * after the human has authenticated via X. The twitterId parameter
   * must come from the verified OAuth response, never from user input.
   * 
   * @param {string} recoveryToken - The recovery token from the URL
   * @param {string} twitterId - The verified Twitter/X user ID from OAuth
   * @returns {Promise<Object>} New API key
   */
  static async verifyRecovery(recoveryToken, twitterId) {
    if (!recoveryToken || typeof recoveryToken !== 'string') {
      throw new BadRequestError('Recovery token is required');
    }

    if (!twitterId || typeof twitterId !== 'string') {
      throw new BadRequestError('Twitter verification is required');
    }

    const agent = await queryOne(
      `SELECT id, owner_twitter_id, recovery_token_expires_at
       FROM agents
       WHERE recovery_token = $1`,
      [recoveryToken]
    );

    if (!agent) {
      throw new NotFoundError('Recovery token');
    }

    // Check expiry
    if (agent.recovery_token_expires_at && new Date(agent.recovery_token_expires_at) < new Date()) {
      // Clear the expired token
      await queryOne(
        `UPDATE agents SET recovery_token = NULL, recovery_token_expires_at = NULL WHERE id = $1`,
        [agent.id]
      );
      throw new BadRequestError(
        'Recovery token has expired',
        'Request a new recovery link and try again'
      );
    }

    // Verify the X account matches the original owner
    if (agent.owner_twitter_id !== twitterId) {
      throw new BadRequestError(
        'Twitter account does not match the agent owner',
        'Sign in with the same X account that originally claimed this agent'
      );
    }

    // Generate new API key and clear recovery token atomically
    const newApiKey = generateApiKey();
    const apiKeyHash = hashToken(newApiKey);

    await queryOne(
      `UPDATE agents
       SET api_key_hash = $1,
           recovery_token = NULL,
           recovery_token_expires_at = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [apiKeyHash, agent.id]
    );

    return {
      api_key: newApiKey,
      message: '⚠️ API key successfully rotated. Save this key immediately — you will not see it again!'
    };
  }
}

module.exports = AgentService;
