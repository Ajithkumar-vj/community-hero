const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const xss = require('xss');
const dbService = require('./dbService');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'community-hero-dev-secret-change-me';
const TOKEN_TTL = '8h';
const ALLOWED_ROLES = new Set(['citizen', 'worker', 'admin']);

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 250,
  standardHeaders: true,
  legacyHeaders: false
}));
app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false
}));

function cleanInput(value) {
  if (typeof value === 'string') return xss(value.trim());
  if (Array.isArray(value)) return value.map(cleanInput);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, cleanInput(val)]));
  }
  return value;
}

app.use((req, _res, next) => {
  req.body = cleanInput(req.body || {});
  req.params = cleanInput(req.params || {});
  req.query = cleanInput(req.query || {});
  next();
});

function runMockAI(title = '', description = '') {
  const text = (title + ' ' + description).toLowerCase();
  let category = 'Infrastructure';
  let priority = 'Medium';
  let confidence = 0.88;
  let keyTags = ['community'];

  if (text.includes('pothole') || text.includes('road') || text.includes('street') || text.includes('asphalt') || text.includes('sidewalk')) {
    category = 'Infrastructure';
    priority = text.includes('major') || text.includes('accident') || text.includes('deep') ? 'High' : 'Medium';
    keyTags = ['road-hazard', 'transport', 'pothole'];
    confidence = 0.94;
  } else if (text.includes('water') || text.includes('leak') || text.includes('pipe') || text.includes('flooding') || text.includes('clog')) {
    category = 'Water & Sanitation';
    priority = text.includes('flood') || text.includes('burst') || text.includes('gushing') ? 'High' : 'Medium';
    keyTags = ['utility', 'water-waste', 'sanitation'];
    confidence = 0.97;
  } else if (text.includes('light') || text.includes('dark') || text.includes('bulb') || text.includes('electricity') || text.includes('blackout') || text.includes('power')) {
    category = 'Utilities & Energy';
    priority = text.includes('pitch black') || text.includes('safety hazard') ? 'High' : 'Low';
    keyTags = ['street-light', 'safety', 'electricity'];
    confidence = 0.92;
  } else if (text.includes('garbage') || text.includes('trash') || text.includes('waste') || text.includes('dump') || text.includes('smell') || text.includes('litter')) {
    category = 'Waste Management';
    priority = text.includes('toxic') || text.includes('smell') || text.includes('days') ? 'Medium' : 'Low';
    keyTags = ['hygiene', 'waste', 'cleanliness'];
    confidence = 0.95;
  } else if (text.includes('drain') || text.includes('drainage') || text.includes('danger') || text.includes('wire') || text.includes('exposed') || text.includes('accident')) {
    category = 'Public Safety';
    priority = 'High';
    keyTags = ['public-safety', 'hazard', 'urgent'];
    confidence = 0.96;
  }

  return {
    category,
    priority,
    confidence,
    tags: keyTags,
    explanation: `AI detected keywords related to ${category.toUpperCase()}. Recommended urgency set to ${priority} with ${Math.round(confidence * 100)}% confidence.`
  };
}

function issueToken(user) {
  return jwt.sign(
    { username: user.username, role: user.role || 'citizen' },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

function isValidUsername(username) {
  return /^[a-zA-Z0-9_]{3,24}$/.test(username);
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (_error) {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function roleRequired(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions' });
    }
    next();
  };
}

function optionalAuthUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;
  return jwt.verify(token, JWT_SECRET);
}

function canCreateRole(creatorRole, targetRole) {
  if (!creatorRole) return targetRole === 'citizen';
  if (creatorRole === 'admin') return ALLOWED_ROLES.has(targetRole);
  if (creatorRole === 'worker') return ['citizen', 'worker'].includes(targetRole);
  return targetRole === 'citizen';
}

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { username, password, role = 'citizen', displayName } = req.body;
    const requestedRole = role || 'citizen';
    const creator = optionalAuthUser(req);

    if (!isValidUsername(username)) {
      return res.status(400).json({ error: 'Username must be 3-24 letters, numbers, or underscores' });
    }
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    if (!ALLOWED_ROLES.has(requestedRole)) {
      return res.status(400).json({ error: 'Invalid role' });
    }
    if (!canCreateRole(creator?.role, requestedRole)) {
      return res.status(403).json({ error: 'You do not have permission to create that role' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await dbService.createUser({ username, passwordHash, role: requestedRole, displayName });
    res.status(201).json({ token: issueToken(user), user });
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    const status = error.message.includes('exists') ? 409 : 500;
    res.status(status).json({ error: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const userRecord = await dbService.findUserByUsername(username || '');
    if (!userRecord) return res.status(401).json({ error: 'Invalid credentials' });

    let validPassword = false;
    if (userRecord.passwordHash) {
      validPassword = await bcrypt.compare(password || '', userRecord.passwordHash);
    } else if (password === 'password123') {
      const passwordHash = await bcrypt.hash(password, 12);
      await dbService.setUserPassword(userRecord.username, passwordHash);
      validPassword = true;
    }

    if (!validPassword) return res.status(401).json({ error: 'Invalid credentials' });

    const user = await dbService.getUser(userRecord.username);
    res.json({ token: issueToken(user), user });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/auth/me', authRequired, async (req, res) => {
  const user = await dbService.getUser(req.user.username);
  res.json(user);
});

app.post('/api/ai/analyze', authRequired, (req, res) => {
  const { title, description } = req.body;
  if (!title && !description) {
    return res.status(400).json({ error: 'Title or description is required for analysis' });
  }

  setTimeout(() => {
    res.json(runMockAI(title, description));
  }, 700);
});

app.get('/api/issues', async (_req, res) => {
  try {
    res.json(await dbService.getIssues());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/issues/:id', async (req, res) => {
  try {
    const issue = await dbService.getIssueById(req.params.id);
    if (!issue) return res.status(404).json({ error: 'Issue not found' });
    res.json(issue);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/issues', authRequired, roleRequired('citizen', 'admin'), async (req, res) => {
  try {
    const { title, description, category, priority, latitude, longitude, image } = req.body;
    if (!title || !description || latitude === undefined || longitude === undefined) {
      return res.status(400).json({ error: 'Missing required fields (title, description, lat, lng)' });
    }

    const newIssue = await dbService.createIssue({
      title,
      description,
      category,
      priority,
      latitude,
      longitude,
      reporter: req.user.username,
      image
    });

    res.status(201).json(newIssue);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/issues/:id/verify', authRequired, roleRequired('citizen', 'admin'), async (req, res) => {
  try {
    res.json(await dbService.verifyIssue(req.params.id, req.user.username));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/issues/:id/flag-fake', authRequired, roleRequired('citizen', 'admin'), async (req, res) => {
  try {
    res.json(await dbService.flagIssueFake(req.params.id, req.user.username));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/issues/:id/confirm-resolved', authRequired, roleRequired('citizen', 'admin'), async (req, res) => {
  try {
    res.json(await dbService.confirmResolved(req.params.id, req.user.username));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/issues/:id/resolve', authRequired, roleRequired('worker', 'admin'), async (req, res) => {
  try {
    const { notes, image } = req.body;
    res.json(await dbService.resolveIssue(req.params.id, req.user.username, notes, image));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/issues/:id/comments', authRequired, async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: 'Comment text is required' });
    const comment = await dbService.addComment(req.params.id, req.user.username, text);
    res.status(201).json(comment);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/users/:username', authRequired, async (req, res) => {
  try {
    if (req.user.username !== req.params.username && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Cannot access another user profile' });
    }
    res.json(await dbService.getUser(req.params.username));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/:username/profile', authRequired, async (req, res) => {
  try {
    if (req.user.username !== req.params.username && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Cannot update another user profile' });
    }
    const { displayName, avatar } = req.body;
    res.json(await dbService.updateUser(req.params.username, { displayName, avatar }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/leaderboard', async (_req, res) => {
  try {
    res.json(await dbService.getLeaderboard());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/dashboard/hotspots', async (_req, res) => {
  try {
    res.json(await dbService.getHotspots());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Community Hero backend server running on http://localhost:${PORT}`);
});
