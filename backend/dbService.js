const fs = require('fs').promises;
const path = require('path');

const dbPath = path.join(__dirname, 'data', 'db.json');

// Helper to read database
async function readDb() {
  try {
    const data = await fs.readFile(dbPath, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Error reading DB, re-initializing...', error);
    // If file doesn't exist, return empty template
    return { issues: [], users: [] };
  }
}

// Helper to write database
async function writeDb(data) {
  try {
    await fs.mkdir(path.dirname(dbPath), { recursive: true });
    await fs.writeFile(dbPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (error) {
    console.error('Error writing to DB:', error);
  }
}

// Database Service Interface
const dbService = {
  // Get all issues
  async getIssues() {
    const db = await readDb();
    return db.issues || [];
  },

  // Get specific issue
  async getIssueById(id) {
    const db = await readDb();
    return db.issues.find(issue => issue.id === id) || null;
  },

  // Create new issue
  async createIssue(issueData) {
    const db = await readDb();
    const newIssue = {
      id: `issue-${Date.now()}`,
      title: issueData.title,
      description: issueData.description,
      category: issueData.category || 'Infrastructure',
      status: 'Reported',
      priority: issueData.priority || 'Medium',
      latitude: parseFloat(issueData.latitude),
      longitude: parseFloat(issueData.longitude),
      reporter: issueData.reporter || 'HeroCitizen',
      createdAt: new Date().toISOString(),
      upvotes: [issueData.reporter || 'HeroCitizen'], // reporter auto-upvotes
      upvoteCount: 1,
      comments: [],
      image: issueData.image || 'default_issue',
      resolution: null
    };

    db.issues.push(newIssue);
    await writeDb(db);

    // Award points to reporter (+15 points for reporting)
    await this.awardPoints(issueData.reporter || 'HeroCitizen', 15);

    return newIssue;
  },

  // Verify/Upvote issue
  async verifyIssue(issueId, username) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    
    if (issueIndex === -1) throw new Error('Issue not found');
    const issue = db.issues[issueIndex];

    if (issue.upvotes.includes(username)) {
      // Remove upvote (toggle off)
      issue.upvotes = issue.upvotes.filter(user => user !== username);
      issue.upvoteCount = issue.upvotes.length;
      await writeDb(db);
      return issue;
    }

    // Add upvote
    issue.upvotes.push(username);
    issue.upvoteCount = issue.upvotes.length;

    // Check consensus threshold (e.g., if total upvotes >= 5, update to Verified)
    if (issue.status === 'Reported' && issue.upvoteCount >= 5) {
      issue.status = 'Verified';
    }

    await writeDb(db);

    // Award points to verifier (+5 points for verifying)
    await this.awardPoints(username, 5);

    return issue;
  },

  // Resolve issue
  async resolveIssue(issueId, username, resolutionNotes, resolutionImage) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    
    if (issueIndex === -1) throw new Error('Issue not found');
    const issue = db.issues[issueIndex];

    issue.status = 'Resolved';
    issue.resolution = {
      resolvedBy: username,
      resolvedAt: new Date().toISOString(),
      notes: resolutionNotes || 'Issue verified as resolved by the community.',
      image: resolutionImage || 'resolved_default'
    };

    await writeDb(db);

    // Award massive points to resolver (+50 points for resolving)
    await this.awardPoints(username, 50);

    // Award bonus points to reporter (+10 points for reporting a successfully resolved issue)
    if (issue.reporter) {
      await this.awardPoints(issue.reporter, 10);
    }

    return issue;
  },

  // Add Comment to issue
  async addComment(issueId, username, text) {
    const db = await readDb();
    const issueIndex = db.issues.findIndex(issue => issue.id === issueId);
    
    if (issueIndex === -1) throw new Error('Issue not found');
    const issue = db.issues[issueIndex];

    const newComment = {
      id: `comment-${Date.now()}`,
      user: username,
      text: text,
      createdAt: new Date().toISOString()
    };

    issue.comments.push(newComment);
    await writeDb(db);

    // Award points to commenter (+2 points for contributing to discussion)
    await this.awardPoints(username, 2);

    return newComment;
  },

  // Get user details
  async getUser(username) {
    const db = await readDb();
    let user = db.users.find(u => u.username === username);
    
    if (!user) {
      // Create user if not exist
      user = {
        username: username,
        displayName: username,
        avatar: '👤',
        points: 10,
        level: 1,
        badges: [
          {
            id: 'badge-1',
            name: 'First Steps',
            description: 'Registered and joined the community helper network.',
            icon: '🌱',
            unlockedAt: new Date().toISOString()
          }
        ],
        completedIssuesCount: 0
      };
      db.users.push(user);
      await writeDb(db);
    }
    return user;
  },

  // Update user profile details
  async updateUser(username, updateData) {
    const db = await readDb();
    const userIndex = db.users.findIndex(u => u.username === username);
    if (userIndex === -1) throw new Error('User not found');
    
    db.users[userIndex] = {
      ...db.users[userIndex],
      ...updateData
    };
    
    await writeDb(db);
    return db.users[userIndex];
  },

  // Award points & calculate level + badges
  async awardPoints(username, pointsToAdd) {
    const db = await readDb();
    const userIndex = db.users.findIndex(u => u.username === username);
    if (userIndex === -1) return; // User might not exist yet if it's a seed or admin user

    const user = db.users[userIndex];
    user.points += pointsToAdd;

    // Calculate level (every 100 points is a level, e.g. Lvl 1: 0-99, Lvl 2: 100-199, etc.)
    const oldLevel = user.level;
    const newLevel = Math.max(1, Math.floor(user.points / 100) + 1);
    
    if (newLevel > oldLevel) {
      user.level = newLevel;
      // Triggers level up notification in the system
    }

    // Award badges based on point milestones if they don't have them
    const badges = user.badges || [];
    
    // Level 3 badge: Local Savior
    if (user.points >= 200 && !badges.some(b => b.id === 'badge-4')) {
      badges.push({
        id: 'badge-4',
        name: 'Local Savior',
        description: 'Earned over 200 points assisting neighbors.',
        icon: '🌟',
        unlockedAt: new Date().toISOString()
      });
    }

    // Level 5 badge: Community Champion
    if (user.points >= 400 && !badges.some(b => b.id === 'badge-5')) {
      badges.push({
        id: 'badge-5',
        name: 'Community Champion',
        description: 'Reached elite status in the community solving network.',
        icon: '👑',
        unlockedAt: new Date().toISOString()
      });
    }

    user.badges = badges;
    await writeDb(db);
  },

  // Get leaderboard
  async getLeaderboard() {
    const db = await readDb();
    // Sort users descending by points
    const sorted = [...db.users].sort((a, b) => b.points - a.points);
    return sorted;
  }
};

module.exports = dbService;
