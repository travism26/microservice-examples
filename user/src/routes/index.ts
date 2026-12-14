import express, { Request, Response } from 'express';
import { User } from '../models/user';
import { NotAuthorizedError, requireAuth } from '@rickjms/microservices-common';
import { RedisClient } from '../redis-client';

const router = express.Router();

// Utility function to format Redis keys
const getUserKey = (id: string) => `user:${id}`;

// Function to fetch a user from the database and cache it in Redis
const fetchUserAndCache = async (userId: string) => {
  const user = await User.findById(userId);
  if (user) {
    const redis = RedisClient.getInstance();
    await redis.set(getUserKey(userId), JSON.stringify(user), 'EX', 3600); // Cache for 1 hour
  }
  return user;
};

/**
 * Route handler for fetching the caller's own record.
 *
 * This endpoint requires authentication. The ID in the path must be the ID in the caller's
 * session token. Any other ID gets a 401, whether or not a record exists.
 *
 * @route GET /api/user/:id
 * @access Private
 * @param {Request} req - Express request object, containing the user's ID in the request parameters.
 * @param {Response} res - Express response object used to send back the user data.
 */
router.get(
  '/api/user/:id',
  requireAuth,
  async (req: Request, res: Response) => {
    const userId = req.params.id;

    if (userId !== req.currentUser!.id) {
      throw new NotAuthorizedError();
    }

    const redis = RedisClient.getInstance();

    // Check Redis for cached user data
    const cachedUser = await redis.get(getUserKey(userId));
    if (cachedUser) {
      console.log('Cache hit: returning user data from Redis');
      return res.send(JSON.parse(cachedUser));
    }

    console.log('Cache miss: fetching user data from the database');
    const user = await fetchUserAndCache(userId);

    if (!user) {
      return res.status(404).send({ error: 'User not found' });
    }

    res.send(user);
  }
);

export { router as indexUserRouter };
