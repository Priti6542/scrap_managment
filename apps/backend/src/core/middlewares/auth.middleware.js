import { verifyToken } from '../utils/jwt.js';
import prisma from '../lib/prisma.js';

const requireAuth = async (req, res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  let decoded;
  try {
    decoded = verifyToken(token);
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        organisationId: true,
        role: true,
        isActive: true,
        organisation: {
          select: { accountState: true },
        },
      },
    });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    }

    const accountState = user.organisation?.accountState;
    if (accountState && accountState !== 'ACTIVE') {
      return res.status(403).json({
        success: false,
        message: `Your account is ${accountState.toLowerCase()}`,
      });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Your account is inactive' });
    }

    req.user = {
      id: user.id,
      organisationId: user.organisationId,
      role: user.role,
    };

    return next();
  } catch (error) {
    return next(error);
  }
};

export default requireAuth;
