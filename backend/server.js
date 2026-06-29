const express = require('express');
const cors = require('cors');
const dbService = require('./dbService');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '10mb' })); // support base64 images

// Dynamic AI categorization helper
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
    priority = 'High'; // safety is usually high priority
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

// ----------------------------------------------------
// API ROUTES
// ----------------------------------------------------

// 1. AI Analysis Endpoint
app.post('/api/ai/analyze', (req, res) => {
  const { title, description } = req.body;
  if (!title && !description) {
    return res.status(400).json({ error: 'Title or description is required for analysis' });
  }

  // Simulate minor network delay for AI analysis feel
  setTimeout(() => {
    const analysis = runMockAI(title, description);
    res.json(analysis);
  }, 1000);
});

// 2. Get all issues
app.get('/api/issues', async (req, res) => {
  try {
    const issues = await dbService.getIssues();
    res.json(issues);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Get single issue
app.get('/api/issues/:id', async (req, res) => {
  try {
    const issue = await dbService.getIssueById(req.params.id);
    if (!issue) return res.status(404).json({ error: 'Issue not found' });
    res.json(issue);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4. Create new issue
app.post('/api/issues', async (req, res) => {
  try {
    const { title, description, category, priority, latitude, longitude, reporter, image } = req.body;
    
    if (!title || !description || !latitude || !longitude) {
      return res.status(400).json({ error: 'Missing required fields (title, description, lat, lng)' });
    }

    const newIssue = await dbService.createIssue({
      title,
      description,
      category,
      priority,
      latitude,
      longitude,
      reporter,
      image
    });

    res.status(201).json(newIssue);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 5. Verify / Upvote issue
app.post('/api/issues/:id/verify', async (req, res) => {
  try {
    const { username } = req.body;
    if (!username) return res.status(400).json({ error: 'Username is required' });

    const updatedIssue = await dbService.verifyIssue(req.params.id, username);
    res.json(updatedIssue);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 6. Resolve issue
app.post('/api/issues/:id/resolve', async (req, res) => {
  try {
    const { username, notes, image } = req.body;
    if (!username) return res.status(400).json({ error: 'Username is required to resolve' });

    const updatedIssue = await dbService.resolveIssue(req.params.id, username, notes, image);
    res.json(updatedIssue);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 7. Add comment to issue
app.post('/api/issues/:id/comments', async (req, res) => {
  try {
    const { username, text } = req.body;
    if (!username || !text) return res.status(400).json({ error: 'Username and comment text are required' });

    const comment = await dbService.addComment(req.params.id, username, text);
    res.status(201).json(comment);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 8. Get user profile
app.get('/api/users/:username', async (req, res) => {
  try {
    const user = await dbService.getUser(req.params.username);
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 9. Update user profile details (e.g. displayName, avatar)
app.post('/api/users/:username/profile', async (req, res) => {
  try {
    const { displayName, avatar } = req.body;
    const updatedUser = await dbService.updateUser(req.params.username, { displayName, avatar });
    res.json(updatedUser);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 10. Get leaderboard
app.get('/api/leaderboard', async (req, res) => {
  try {
    const leaderboard = await dbService.getLeaderboard();
    res.json(leaderboard);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Start Server
app.listen(PORT, () => {
  console.log(`🚀 Community Hero backend server running on http://localhost:${PORT}`);
});
