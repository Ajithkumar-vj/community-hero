const fs = require('fs').promises;
const path = require('path');

const dbPath = path.join(__dirname, 'data', 'db.json');
const DEFAULT_ROLE = 'citizen';
const VALID_ROLES = new Set(['citizen', 'worker', 'admin']);

function normalizeRole(role) {
  return VALID_ROLES.has(role) ? role : DEFAULT_ROLE;
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, ...safeUser } = user;
  return {
    ...safeUser,
    role: normalizeRole(safeUser.role)
  };
}

function ensureCollections(db) {
  db.issues = db.issues || [];
  db.users = db.users || [];
  return db;
}

async function readDb() {
  try {
    const data = await fs.readFile(dbPath, 'utf8');
    return ensureCollections(JSON.parse(data));
  } catch (error) {
    console.error('Error reading DB, re-initializing...', error);
    return { issues: [], users: [] };
  }
}

async function writeDb(data) {
  try {
    await fs.mkdir(path.dirname(dbPath), { recursive: true });
    await fs.writeFile(dbPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (error) {
    console.error('Error writing to DB:', error);
  }
}

const dbService = {
  async getIssues() {
    const db = await readDb();
    return db.issues;
  },

  async getIssueById(id) {
    const db = await readDb();
    return db.issues.find(issue => issue.id === id) || null;
  },

  async findUserByUsername(username) {
    const db = await readDb();
    return db.users.find(user => user.username.toLowerCase() === String(username).toLowerCase()) || null;
  },

  async createUser({ username, passwordHash, role = DEFAULT_ROLE, displayName }) {
    const db = await readDb();
    if (db.users.some(user => user.username.toLowerCase() === username.toLowerCase())) {
      throw new Error('Username already exists');
    }

    const safeRole = normalizeRole(role);
    const user = {
      username,
      displayName: displayName || username,
      avatar: safeRole === 'admin' ? 'Admin' : safeRole === 'worker' ? 'Worker' : 'Citizen',
      role: safeRole,
      passwordHash,
      points: 10,
      level: 1,
      badges: [
        {
          id: 'badge-1',
          name: 'First Steps',
          description: 'Registered and joined the community helper network.',
          icon: 'New',
          unlockedAt: new Date().toISOString()
        }
      ],
      completedIssuesCount: 0
    };

    db.users.push(user);
    await writeDb(db);
    return publicUser(user);
  },

  async setUserPassword(username, passwordHash) {
    const db = await readDb();
    const user = db.users.find(u => u.username.toLowerCase() === String(username).toLowerCase());
    if (!user) throw new Error('User not found');
    user.passwordHash = passwordHash;
    user.role = normalizeRole(user.role);
    await writeDb(db);
    return publicUser(user);
  },

  async createIssue(issueData) {
    const db = await readDb();
    const reporter = issueData.reporter || 'api/ai/analyze';
    const newIssue = {
      id: `issue-${Date.now()}`,
      title: issueData.title,
      description: issueData.description,
      category: issueData.category || 'Infrastructure',
      status: 'Reported',
      priority: issueData.priority || 'Medium',
      latitude: parseFloat(issueData.latitude),
      longitude: parseFloat(issueData.longitude),
      reporter,
      createdAt: new Date().toISOString(),
      upvotes: [reporter],
      upvoteCount: 1,
      fakeFlags: [],
      fakeFlagCount: 0,
      resolvedConfirmations: [],
      resolvedConfirmationCount: 0,
      comments: [],
      image: issueData.image || 'default_issue',
      resolution: null
    };

    db.issues.push(newIssue);
    await writeDb(db);
    await this.awardPoints(reporter, 15);
    return newIssue;
  },

  async verifyIssue(issueId, username) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    if (issueIndex === -1) throw new Error('Issue not found');

    const issue = db.issues[issueIndex];
    issue.upvotes = issue.upvotes || [];
    issue.fakeFlags = issue.fakeFlags || [];

    if (issue.upvotes.includes(username)) {
      issue.upvotes = issue.upvotes.filter(user => user !== username);
      issue.upvoteCount = issue.upvotes.length;
      await writeDb(db);
      return issue;
    }

    issue.upvotes.push(username);
    issue.fakeFlags = issue.fakeFlags.filter(user => user !== username);
    issue.upvoteCount = issue.upvotes.length;
    issue.fakeFlagCount = issue.fakeFlags.length;

    if (issue.status === 'Reported' && issue.upvoteCount >= 5) {
      issue.status = 'Verified';
    }
    if (issue.status === 'Disputed' && issue.upvoteCount >= issue.fakeFlagCount) {
      issue.status = issue.upvoteCount >= 5 ? 'Verified' : 'Reported';
    }

    await writeDb(db);
    await this.awardPoints(username, 5);
    return issue;
  },

  async flagIssueFake(issueId, username) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    if (issueIndex === -1) throw new Error('Issue not found');

    const issue = db.issues[issueIndex];
    if (issue.reporter === username) throw new Error('Reporter cannot flag their own report as fake');

    issue.upvotes = issue.upvotes || [];
    issue.fakeFlags = issue.fakeFlags || [];

    if (issue.fakeFlags.includes(username)) {
      issue.fakeFlags = issue.fakeFlags.filter(user => user !== username);
    } else {
      issue.fakeFlags.push(username);
      issue.upvotes = issue.upvotes.filter(user => user !== username);
    }

    issue.upvoteCount = issue.upvotes.length;
    issue.fakeFlagCount = issue.fakeFlags.length;

    if (issue.status !== 'Resolved' && issue.fakeFlagCount >= 3 && issue.fakeFlagCount > issue.upvoteCount) {
      issue.status = 'Disputed';
    } else if (issue.status === 'Disputed' && issue.upvoteCount >= issue.fakeFlagCount) {
      issue.status = issue.upvoteCount >= 5 ? 'Verified' : 'Reported';
    }

    await writeDb(db);
    return issue;
  },

  async confirmResolved(issueId, username) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    if (issueIndex === -1) throw new Error('Issue not found');

    const issue = db.issues[issueIndex];
    if (issue.status !== 'Resolved') throw new Error('Only resolved issues can be confirmed');

    issue.resolvedConfirmations = issue.resolvedConfirmations || [];
    if (issue.resolvedConfirmations.includes(username)) {
      issue.resolvedConfirmations = issue.resolvedConfirmations.filter(user => user !== username);
    } else {
      issue.resolvedConfirmations.push(username);
      await this.awardPoints(username, 3);
    }

    issue.resolvedConfirmationCount = issue.resolvedConfirmations.length;
    await writeDb(db);
    return issue;
  },

  async resolveIssue(issueId, username, resolutionNotes, resolutionImage) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    if (issueIndex === -1) throw new Error('Issue not found');

    const issue = db.issues[issueIndex];
    issue.status = 'Resolved';
    issue.resolvedConfirmations = issue.resolvedConfirmations || [];
    issue.resolvedConfirmationCount = issue.resolvedConfirmations.length;
    issue.resolution = {
      resolvedBy: username,
      resolvedAt: new Date().toISOString(),
      notes: resolutionNotes || 'Issue closed by an authorized worker.',
      image: resolutionImage || 'resolved_default'
    };

    await writeDb(db);
    await this.awardPoints(username, 50);
    await this.incrementCompletedIssues(username);

    if (issue.reporter) {
      await this.awardPoints(issue.reporter, 10);
    }

    return issue;
  },

  async addComment(issueId, username, text) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    if (issueIndex === -1) throw new Error('Issue not found');

    const issue = db.issues[issueIndex];
    issue.comments = issue.comments || [];
    const newComment = {
      id: `comment-${Date.now()}`,
      user: username,
      text,
      createdAt: new Date().toISOString()
    };

    issue.comments.push(newComment);
    await writeDb(db);
    await this.awardPoints(username, 2);
    return newComment;
  },

  async getUser(username) {
    const db = await readDb();
    let user = db.users.find(u => u.username === username);

    if (!user) {
      user = {
        username,
        displayName: username,
        avatar: 'Citizen',
        role: DEFAULT_ROLE,
        points: 10,
        level: 1,
        badges: [
          {
            id: 'badge-1',
            name: 'First Steps',
            description: 'Registered and joined the community helper network.',
            icon: 'New',
            unlockedAt: new Date().toISOString()
          }
        ],
        completedIssuesCount: 0
      };
      db.users.push(user);
      await writeDb(db);
    }

    user.role = normalizeRole(user.role);
    return publicUser(user);
  },

  async updateUser(username, updateData) {
    const db = await readDb();
    const userIndex = db.users.findIndex(u => u.username === username);
    if (userIndex === -1) throw new Error('User not found');

    db.users[userIndex] = {
      ...db.users[userIndex],
      ...updateData,
      role: normalizeRole(db.users[userIndex].role)
    };

    await writeDb(db);
    return publicUser(db.users[userIndex]);
  },

  async awardPoints(username, pointsToAdd) {
    const db = await readDb();
    const userIndex = db.users.findIndex(u => u.username === username);
    if (userIndex === -1) return;

    const user = db.users[userIndex];
    user.points = (user.points || 0) + pointsToAdd;
    const oldLevel = user.level || 1;
    const newLevel = Math.max(1, Math.floor(user.points / 100) + 1);

    if (newLevel > oldLevel) {
      user.level = newLevel;
    }

    const badges = user.badges || [];
    if (user.points >= 200 && !badges.some(b => b.id === 'badge-4')) {
      badges.push({
        id: 'badge-4',
        name: 'Local Savior',
        description: 'Earned over 200 points assisting neighbors.',
        icon: 'Star',
        unlockedAt: new Date().toISOString()
      });
    }

    if (user.points >= 400 && !badges.some(b => b.id === 'badge-5')) {
      badges.push({
        id: 'badge-5',
        name: 'Community Champion',
        description: 'Reached elite status in the community solving network.',
        icon: 'Crown',
        unlockedAt: new Date().toISOString()
      });
    }

    user.badges = badges;
    await writeDb(db);
  },

  async incrementCompletedIssues(username) {
    const db = await readDb();
    const user = db.users.find(u => u.username === username);
    if (!user) return;
    user.completedIssuesCount = (user.completedIssuesCount || 0) + 1;
    await writeDb(db);
  },

  async getLeaderboard() {
    const db = await readDb();
    return [...db.users].map(publicUser).sort((a, b) => b.points - a.points);
  },

  async getHotspots() {
    const db = await readDb();
    const buckets = new Map();

    db.issues
      .filter(issue => issue.status !== 'Resolved')
      .forEach(issue => {
        const lat = Number(issue.latitude);
        const lng = Number(issue.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
        const hotspot = buckets.get(key) || {
          id: `hotspot-${key}`,
          latitude: Number(lat.toFixed(2)),
          longitude: Number(lng.toFixed(2)),
          count: 0,
          highPriorityCount: 0,
          categories: {}
        };

        hotspot.count += 1;
        if (issue.priority === 'High') hotspot.highPriorityCount += 1;
        hotspot.categories[issue.category] = (hotspot.categories[issue.category] || 0) + 1;
        buckets.set(key, hotspot);
      });

    return [...buckets.values()]
      .map(hotspot => ({
        ...hotspot,
        score: hotspot.count + hotspot.highPriorityCount * 2,
        topCategory: Object.entries(hotspot.categories).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Mixed'
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }
};

module.exports = dbService;
