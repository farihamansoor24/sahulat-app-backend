import crypto from 'crypto';
import User from '../models/User.js';
import { signToken } from '../utils/jwt.js';
import { asCleanString } from '../utils/sanitize.js';
import sendEmail from '../utils/sendEmail.js';

function constantTimeCompare(a, b) {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function register(req, res, next) {
  try {
    const name = asCleanString(req.body.name, 100);
    const email = asCleanString(req.body.email, 160).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const area = asCleanString(req.body.area, 120);
    const phone = asCleanString(req.body.phone, 30);
    const requestedRole = asCleanString(req.body.role, 20) || 'customer';
    const adminInviteCode = asCleanString(req.body.adminInviteCode, 120);

    if (!name || !email || !password || !area) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, password, and area are required.',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const allowedRoles = ['customer', 'provider', 'admin'];
    if (!allowedRoles.includes(requestedRole)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role selected. Must be customer, provider, or admin.',
      });
    }

    if (requestedRole === 'admin') {
      const configuredInviteCode = process.env.ADMIN_INVITE_CODE;
      if (!configuredInviteCode) {
        return res.status(403).json({
          success: false,
          message: 'Admin registration is disabled because ADMIN_INVITE_CODE is not configured.',
        });
      }
      if (!adminInviteCode || !constantTimeCompare(adminInviteCode, configuredInviteCode)) {
        return res.status(403).json({
          success: false,
          message: 'Invalid admin invite code.',
        });
      }
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    const userData = {
      name,
      email,
      password,
      role: requestedRole,
      area,
      phone,
    };

    if (requestedRole === 'provider') {
      const category = asCleanString(req.body.category, 20);
      userData.providerProfile = {
        category: ['Home', 'Health'].includes(category) ? category : null,
        verificationStatus: 'unverified',
      };
    }

    const user = await User.create(userData);
    const token = signToken(user);

    return res.status(201).json({
      success: true,
      message: 'Registration successful.',
      token,
      user: user.toSafeJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const email = asCleanString(req.body.email, 160).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
      });
    }

    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: user.toSafeJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getMe(req, res) {
  return res.status(200).json({
    success: true,
    user: req.user.toSafeJSON(),
  });
}

export async function forgotPassword(req, res, next) {
  try {
    const email = asCleanString(req.body.email, 160).toLowerCase();
    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your registered email address.',
      });
    }

    const user = await User.findOne({ email });

    if (!user) {
      // Generic response prevents account enumeration
      return res.status(200).json({
        success: true,
        message: 'If an account with that email exists, a password reset link has been sent.',
      });
    }

    const rawResetToken = user.getResetPasswordToken();
    await user.save({ validateBeforeSave: false });

    const clientBaseUrl = (process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const resetUrl = `${clientBaseUrl}/reset-password/${rawResetToken}`;

    const message = [
      `Hello ${user.name},`,
      '',
      'You requested a password reset for your Sahulat Services Platform account.',
      `Please reset your password using this link (valid for 15 minutes):`,
      resetUrl,
      '',
      'If you did not request this, please ignore this email.',
    ].join('\n');

    try {
      await sendEmail({
        to: user.email,
        subject: 'Sahulat Services - Password Reset Request',
        text: message,
        html: `<p>Hello ${user.name},</p><p>You requested a password reset for your Sahulat Services account.</p><p><a href="${resetUrl}">Reset Password</a> (valid for 15 minutes)</p><p>If you did not request this, please ignore this email.</p>`,
      });
    } catch (mailError) {
      user.resetPasswordToken = undefined;
      user.resetPasswordExpire = undefined;
      await user.save({ validateBeforeSave: false });
      return next(new Error(`Unable to send password reset email: ${mailError.message}`));
    }

    return res.status(200).json({
      success: true,
      message: 'If an account with that email exists, a password reset link has been sent.',
    });
  } catch (error) {
    return next(error);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const rawToken = asCleanString(req.params.token, 128);
    const newPassword = typeof req.body.password === 'string' ? req.body.password : '';

    if (!rawToken || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Reset token and new password are required.',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');

    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: new Date() },
    }).select('+resetPasswordToken +resetPasswordExpire');

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Password reset token is invalid or has expired.',
      });
    }

    user.password = newPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    await user.save();

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      message: 'Password has been reset successfully.',
      token,
      user: user.toSafeJSON(),
    });
  } catch (error) {
    return next(error);
  }
}
