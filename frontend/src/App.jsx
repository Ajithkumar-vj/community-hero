import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  LayoutDashboard, 
  Map as MapIcon, 
  PlusCircle, 
  Trophy, 
  User, 
  ThumbsUp, 
  MessageSquare, 
  Check, 
  X, 
  Award, 
  Sparkles, 
  Send,
  MapPin,
  TrendingUp,
  AlertTriangle,
  Smile,
  ShieldAlert,
  LogOut,
  KeyRound,
  UserPlus,
  Flame
} from 'lucide-react';
import L from 'leaflet';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

// Category Configuration Helper
const CATEGORY_MAP = {
  'Infrastructure': { emoji: '🚧', color: 'var(--color-primary)', class: 'cat-Infrastructure' },
  'Water & Sanitation': { emoji: '💧', color: 'var(--color-info)', class: 'cat-Water' },
  'Utilities & Energy': { emoji: '💡', color: 'var(--color-warning)', class: 'cat-Utilities' },
  'Waste Management': { emoji: '♻️', color: 'var(--color-secondary)', class: 'cat-Waste' },
  'Public Safety': { emoji: '🛡️', color: 'var(--color-danger)', class: 'cat-Safety' }
};

function getCategoryConfig(category) {
  return CATEGORY_MAP[category] || { emoji: '📍', color: 'var(--color-primary)', class: 'cat-Infrastructure' };
}

function getAvatarLabel(avatar, fallbackName = '') {
  const rawAvatar = String(avatar || '').trim();
  const rawFallback = String(fallbackName || '').trim();

  if (rawAvatar && /\p{Extended_Pictographic}/u.test(rawAvatar)) {
    return rawAvatar;
  }

  const source = rawAvatar || rawFallback || '?';
  const words = source.match(/[a-zA-Z0-9]+/g) || [];

  if (words.length > 1) {
    return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  }

  return source.slice(0, 2).toUpperCase();
}

function formatRelativeTime(value) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return 'Recently';

  const diffMs = Date.now() - time;
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));

  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;

  return new Date(value).toLocaleDateString();
}

function buildActivityFeed(issues, leaderboard) {
  const activities = [];

  issues.forEach((issue) => {
    activities.push({
      id: `${issue.id}-created`,
      icon: 'NEW',
      title: `${issue.reporter || 'A neighbor'} reported ${issue.title}`,
      time: issue.createdAt,
      status: issue.category
    });

    if (issue.status === 'Resolved' && issue.resolution?.resolvedAt) {
      activities.push({
        id: `${issue.id}-resolved`,
        icon: 'FIX',
        title: `${issue.resolution.resolvedBy || 'A hero'} resolved ${issue.title}`,
        time: issue.resolution.resolvedAt,
        status: 'Resolved'
      });
    }

    if ((issue.upvoteCount || 0) >= 3) {
      activities.push({
        id: `${issue.id}-votes`,
        icon: 'VOTE',
        title: `${issue.title} reached ${issue.upvoteCount} community verifications`,
        time: issue.createdAt,
        status: issue.status
      });
    }

    if ((issue.resolvedConfirmationCount || 0) > 0) {
      activities.push({
        id: `${issue.id}-confirmed`,
        icon: 'OK',
        title: `${issue.resolvedConfirmationCount} neighbor${issue.resolvedConfirmationCount === 1 ? '' : 's'} confirmed ${issue.title} was resolved`,
        time: issue.resolution?.resolvedAt || issue.createdAt,
        status: 'Confirmed'
      });
    }

    (issue.comments || []).forEach((comment) => {
      activities.push({
        id: `${issue.id}-${comment.id}`,
        icon: 'COM',
        title: `${comment.user} commented on ${issue.title}`,
        time: comment.createdAt,
        status: 'Discussion'
      });
    });
  });

  leaderboard.forEach((user) => {
    (user.badges || []).forEach((badge) => {
      if (!badge.unlockedAt) return;
      activities.push({
        id: `${user.username}-${badge.id}`,
        icon: 'BAD',
        title: `${user.displayName || user.username} unlocked ${badge.name}`,
        time: badge.unlockedAt,
        status: 'Badge'
      });
    });
  });

  return activities
    .filter((activity) => activity.time)
    .sort((a, b) => new Date(b.time) - new Date(a.time))
    .slice(0, 8);
}

export default function App() {
  // Navigation & View State
  const [currentView, setCurrentView] = useState('dashboard');
  const [issues, setIssues] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [hotspots, setHotspots] = useState([]);
  const [authToken, setAuthToken] = useState(() => localStorage.getItem('communityHeroToken') || '');
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({
    username: 'HeroCitizen',
    password: 'password123',
    displayName: '',
    role: 'citizen'
  });
  
  // Modals & Details State
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [toasts, setToasts] = useState([]);
  
  // Map Filter State
  const [mapFilter, setMapFilter] = useState('All');
  
  // Issue Creation Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCat, setNewCat] = useState('Infrastructure');
  const [newPriority, setNewPriority] = useState('Medium');
  const [newLat, setNewLat] = useState(12.9716);
  const [newLng, setNewLng] = useState(77.5946);
  const [newImage, setNewImage] = useState(''); // base64 or identifier
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState(null);
  
  // Resolution Dialog State
  const [resNotes, setResNotes] = useState('');
  const [resImage, setResImage] = useState('resolved_custom');
  
  // Comment Form State
  const [commentText, setCommentText] = useState('');

  // DOM Refs for Maps & Charts
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const reportMapContainerRef = useRef(null);
  const reportMapInstanceRef = useRef(null);
  const chartInstanceRef = useRef(null);
  const chartCanvasRef = useRef(null);
  const reportMarkerRef = useRef(null);

  // ----------------------------------------------------
  // INITIAL DATA FETCH & PROFILE RESOLUTION
  // ----------------------------------------------------
  useEffect(() => {
    fetchIssues();
    fetchLeaderboard();
    fetchHotspots();
    if (authToken) fetchCurrentUser();
  }, [authToken]);

  const canReport = currentUser && ['citizen', 'admin'].includes(currentUser.role);
  const canClose = currentUser && ['worker', 'admin'].includes(currentUser.role);
  const canValidate = currentUser && ['citizen', 'admin'].includes(currentUser.role);
  const canCreateUsers = currentUser && ['admin', 'worker'].includes(currentUser.role);
  const isManagedUserCreate = currentView === 'login' && canCreateUsers;
  const activityFeed = useMemo(() => buildActivityFeed(issues, leaderboard), [issues, leaderboard]);
  const signupRoleOptions = useMemo(() => {
    if (currentUser?.role === 'admin') {
      return [
        { value: 'citizen', label: 'Citizen' },
        { value: 'worker', label: 'Worker' },
        { value: 'admin', label: 'Admin' }
      ];
    }
    if (currentUser?.role === 'worker') {
      return [
        { value: 'citizen', label: 'Citizen' },
        { value: 'worker', label: 'Worker' }
      ];
    }
    return [{ value: 'citizen', label: 'Citizen' }];
  }, [currentUser?.role]);

  useEffect(() => {
    if (!signupRoleOptions.some(option => option.value === authForm.role)) {
      setAuthForm(prev => ({ ...prev, role: signupRoleOptions[0].value }));
    }
  }, [authForm.role, signupRoleOptions]);

  useEffect(() => {
    if (isManagedUserCreate && authMode !== 'signup') {
      setAuthMode('signup');
    }
  }, [authMode, isManagedUserCreate]);

  const apiFetch = async (url, options = {}) => {
    const headers = {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(options.headers || {})
    };
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      handleLogout();
      throw new Error('Session expired. Please log in again.');
    }
    return res;
  };

  const fetchIssues = async () => {
    try {
      const res = await fetch('/api/issues');
      const data = await res.json();
      setIssues(data);
      
      // If modal is open, update selected issue to reflect new state
      if (selectedIssue) {
        const updated = data.find(i => i.id === selectedIssue.id);
        if (updated) setSelectedIssue(updated);
      }
    } catch (error) {
      showToast('Error loading issues from server', 'error');
    }
  };

  const fetchCurrentUser = async () => {
    try {
      const res = await apiFetch('/api/auth/me');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Profile failed');
      setCurrentUser(data);
    } catch (error) {
      showToast('Error loading user profile', 'error');
    }
  };

  const fetchLeaderboard = async () => {
    try {
      const res = await fetch('/api/leaderboard');
      const data = await res.json();
      setLeaderboard(data);
    } catch (error) {
      showToast('Error loading leaderboard', 'error');
    }
  };

  const fetchHotspots = async () => {
    try {
      const res = await fetch('/api/dashboard/hotspots');
      const data = await res.json();
      setHotspots(data);
    } catch (error) {
      showToast('Error loading hotspot analysis', 'error');
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = authMode === 'signup'
        ? { ...authForm, role: authForm.role || signupRoleOptions[0].value }
        : { username: authForm.username, password: authForm.password };
      const res = await fetch(`/api/auth/${authMode}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authMode === 'signup' && authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed');

      if (authMode === 'signup' && currentUser) {
        setAuthForm(prev => ({
          ...prev,
          username: '',
          password: '',
          displayName: '',
          role: signupRoleOptions[0].value
        }));
        await fetchLeaderboard();
      } else {
        localStorage.setItem('communityHeroToken', data.token);
        setAuthToken(data.token);
        setCurrentUser(data.user);
        setCurrentView('dashboard');
      }

      showToast(authMode === 'signup' ? 'Account created' : 'Logged in', 'success');
    } catch (error) {
      showToast(error.message, 'error');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('communityHeroToken');
    setAuthToken('');
    setCurrentUser(null);
    setSelectedIssue(null);
    setCurrentView('dashboard');
  };

  // Toast Helper
  const showToast = (message, type = 'success') => {
    const id = Date.now();
    const color = type === 'success' ? 'var(--color-success)' : type === 'error' ? 'var(--color-danger)' : 'var(--color-info)';
    setToasts(prev => [...prev, { id, message, type, color }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  // ----------------------------------------------------
  // ACTION DISPATCHERS
  // ----------------------------------------------------
  const handleVerify = async (issueId) => {
    if (!currentUser) return;
    try {
      const res = await apiFetch(`/api/issues/${issueId}/verify`, { method: 'POST' });
      const updatedIssue = await res.json();
      if (!res.ok) throw new Error(updatedIssue.error || 'Action failed');

      await fetchIssues();
      await fetchCurrentUser();
      await fetchLeaderboard();
      await fetchHotspots();
      
      const didUpvote = updatedIssue.upvotes.includes(currentUser.username);
      showToast(didUpvote ? 'Report verified! +5 Hero Points earned' : 'Verification removed', 'success');
    } catch (error) {
      showToast(error.message || 'Action failed', 'error');
    }
  };

  const handleFlagFake = async (issueId) => {
    if (!currentUser) return;
    try {
      const res = await apiFetch(`/api/issues/${issueId}/flag-fake`, { method: 'POST' });
      const updatedIssue = await res.json();
      if (!res.ok) throw new Error(updatedIssue.error || 'Flag failed');

      await fetchIssues();
      await fetchHotspots();
      const didFlag = updatedIssue.fakeFlags?.includes(currentUser.username);
      showToast(didFlag ? 'Report flagged for review' : 'Fake flag removed', 'success');
    } catch (error) {
      showToast(error.message || 'Flag failed', 'error');
    }
  };

  const handleConfirmResolved = async (issueId) => {
    if (!currentUser) return;
    try {
      const res = await apiFetch(`/api/issues/${issueId}/confirm-resolved`, { method: 'POST' });
      const updatedIssue = await res.json();
      if (!res.ok) throw new Error(updatedIssue.error || 'Confirmation failed');

      await fetchIssues();
      await fetchCurrentUser();
      await fetchLeaderboard();
      const didConfirm = updatedIssue.resolvedConfirmations?.includes(currentUser.username);
      showToast(didConfirm ? 'Resolution confirmed! +3 Hero Points earned' : 'Resolution confirmation removed', 'success');
    } catch (error) {
      showToast(error.message || 'Confirmation failed', 'error');
    }
  };

  const handleResolve = async (e) => {
    e.preventDefault();
    if (!currentUser || !selectedIssue) return;
    try {
      const res = await apiFetch(`/api/issues/${selectedIssue.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          notes: resNotes,
          image: resImage
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to resolve issue');
      
      await fetchIssues();
      await fetchCurrentUser();
      await fetchLeaderboard();
      await fetchHotspots();
      
      setResNotes('');
      showToast('Issue marked as resolved! +50 Hero Points earned', 'success');
    } catch (error) {
      showToast(error.message || 'Failed to resolve issue', 'error');
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!currentUser || !selectedIssue || !commentText.trim()) return;
    try {
      const res = await apiFetch(`/api/issues/${selectedIssue.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          text: commentText
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Comment failed');
      
      await fetchIssues();
      await fetchCurrentUser();
      setCommentText('');
      showToast('Comment posted! +2 Hero Points earned', 'success');
    } catch (error) {
      showToast(error.message || 'Comment failed', 'error');
    }
  };

  const handleAIAnalyze = async () => {
    if (!newTitle.trim() && !newDesc.trim()) {
      showToast('Please type a Title or Description to analyze', 'info');
      return;
    }
    
    setIsAnalyzing(true);
    setAiSuggestion(null);
    try {
      const res = await apiFetch('/api/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle, description: newDesc })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI service unavailable');
      
      setAiSuggestion(data);
      setNewCat(data.category);
      setNewPriority(data.priority);
      showToast('AI analysis complete! Auto-filled category & priority', 'success');
    } catch (error) {
      showToast(error.message || 'AI service unavailable', 'error');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCreateIssue = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDesc.trim()) {
      showToast('Please fill in title and description', 'error');
      return;
    }
    if (!canReport) {
      showToast('Only citizens and admins can submit public reports', 'error');
      return;
    }

    try {
      const res = await apiFetch('/api/issues', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle,
          description: newDesc,
          category: newCat,
          priority: newPriority,
          latitude: newLat,
          longitude: newLng,
          image: newImage || 'default_issue'
        })
      });
      
      if (res.ok) {
        showToast('Report submitted! +15 Hero Points earned', 'success');
        
        // Reset form
        setNewTitle('');
        setNewDesc('');
        setNewCat('Infrastructure');
        setNewPriority('Medium');
        setNewImage('');
        setAiSuggestion(null);
        
        await fetchIssues();
        await fetchCurrentUser();
        await fetchLeaderboard();
        await fetchHotspots();
        
        setCurrentView('map'); // switch to map to see the report
      } else {
        showToast('Submission failed', 'error');
      }
    } catch (error) {
      showToast('Server error during submission', 'error');
    }
  };

  // Drag-and-drop Image Upload Simulation
  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewImage(reader.result);
        showToast('Image uploaded successfully', 'success');
      };
      reader.readAsDataURL(file);
    }
  };

  // ----------------------------------------------------
  // CHART RENDERING (DASHBOARD)
  // ----------------------------------------------------
  useEffect(() => {
    if (currentView !== 'dashboard' || !chartCanvasRef.current || issues.length === 0) return;

    // Destroy old chart if exists
    if (chartInstanceRef.current) {
      chartInstanceRef.current.destroy();
    }

    // Count categories
    const categories = ['Infrastructure', 'Water & Sanitation', 'Utilities & Energy', 'Waste Management', 'Public Safety'];
    const counts = categories.map(cat => issues.filter(i => i.category === cat).length);
    const colors = ['#6366f1', '#06b6d4', '#f59e0b', '#c084fc', '#ef4444'];

    const ctx = chartCanvasRef.current.getContext('2d');
    chartInstanceRef.current = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: categories,
        datasets: [{
          data: counts,
          backgroundColor: colors,
          borderColor: '#0b0f19',
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '58%',
        radius: '78%',
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: '#94a3b8',
              boxWidth: 28,
              padding: 12,
              font: { family: 'Inter', size: 11 }
            }
          }
        }
      }
    });

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
      }
    };
  }, [currentView, issues]);

  // ----------------------------------------------------
  // MAIN ISSUES MAP RENDERING
  // ----------------------------------------------------
  useEffect(() => {
    if (currentView !== 'map' || !mapContainerRef.current) return;

    // Destroy map if exists
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
    }

    // Initialize Map centered around Bangalore/Bengaluru coordinates
    const map = L.map(mapContainerRef.current).setView([12.9716, 77.5946], 13);
    mapInstanceRef.current = map;

    // Dark tiles styling layer
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    // Apply Filter
    const filteredIssues = mapFilter === 'All' 
      ? issues 
      : issues.filter(i => i.category.toLowerCase().includes(mapFilter.toLowerCase()));

    // Add Markers
    filteredIssues.forEach(issue => {
      const config = getCategoryConfig(issue.category);
      const isResolved = issue.status === 'Resolved';
      
      const markerHtml = `
        <div class="custom-map-marker ${issue.category.split(' ')[0]}" 
             style="border-color: ${isResolved ? 'var(--color-success)' : 'white'};">
          <span>${config.emoji}</span>
        </div>
      `;

      const marker = L.marker([issue.latitude, issue.longitude], {
        icon: L.divIcon({
          className: 'marker-wrapper',
          html: markerHtml,
          iconSize: [36, 36],
          iconAnchor: [18, 18]
        })
      }).addTo(map);

      // Bind detailed popup content
      const popupHtml = `
        <div class="map-popup-card">
          <div class="map-popup-header">
            <span class="map-popup-category cat-${issue.category.split(' ')[0]}">${config.emoji} ${issue.category}</span>
            <div class="map-popup-title">${issue.title}</div>
          </div>
          <div class="map-popup-body">
            <div>${issue.description.substring(0, 70)}...</div>
            <div class="map-popup-meta">
              <span class="map-popup-status status-${issue.status}">${issue.status}</span>
              <span>👍 ${issue.upvoteCount} votes</span>
            </div>
          </div>
          <button class="map-popup-btn" id="popup-btn-${issue.id}">View Full Details</button>
        </div>
      `;

      marker.bindPopup(popupHtml, { closeButton: false, minWidth: 250 });

      marker.on('popupopen', () => {
        const btn = document.getElementById(`popup-btn-${issue.id}`);
        if (btn) {
          btn.addEventListener('click', () => {
            setSelectedIssue(issue);
          });
        }
      });
    });

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [currentView, issues, mapFilter]);

  // ----------------------------------------------------
  // REPORT PICKER MAP RENDERING
  // ----------------------------------------------------
  useEffect(() => {
    if (currentView !== 'report' || !reportMapContainerRef.current) return;

    if (reportMapInstanceRef.current) {
      reportMapInstanceRef.current.remove();
    }

    const map = L.map(reportMapContainerRef.current).setView([newLat, newLng], 13);
    reportMapInstanceRef.current = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    // Initial pin marker
    const marker = L.marker([newLat, newLng], { draggable: true }).addTo(map);
    reportMarkerRef.current = marker;

    marker.on('dragend', () => {
      const position = marker.getLatLng();
      setNewLat(position.lat.toFixed(5));
      setNewLng(position.lng.toFixed(5));
    });

    map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      marker.setLatLng(e.latlng);
      setNewLat(lat.toFixed(5));
      setNewLng(lng.toFixed(5));
    });

    return () => {
      if (reportMapInstanceRef.current) {
        reportMapInstanceRef.current.remove();
        reportMapInstanceRef.current = null;
      }
    };
  }, [currentView]);

  // ----------------------------------------------------
  // CORE LAYOUT RENDERING
  // ----------------------------------------------------
  return (
    <div class="app-container">
      {/* Toast Notification Box */}
      <div class="toast-container">
        {toasts.map(toast => (
          <div key={toast.id} class="toast" style={{ '--toast-color': toast.color }}>
            <div>{toast.type === 'error' ? '⚠️' : '⚡'}</div>
            <div>{toast.message}</div>
          </div>
        ))}
      </div>

      {/* 1. Sidebar Navigation */}
      <aside class="sidebar">
        <div class="logo-section">
          <div class="logo-icon">
            <Sparkles size={20} />
          </div>
          <span class="logo-text">HERO PORTAL</span>
        </div>

        <nav class="sidebar-nav">
          <div 
            class={`nav-item ${currentView === 'dashboard' ? 'active' : ''}`}
            onClick={() => setCurrentView('dashboard')}
            id="nav-dashboard"
          >
            <LayoutDashboard size={18} />
            <span>Dashboard</span>
          </div>

          <div 
            class={`nav-item ${currentView === 'map' ? 'active' : ''}`}
            onClick={() => setCurrentView('map')}
            id="nav-map"
          >
            <MapIcon size={18} />
            <span>Problem Map</span>
          </div>

          <div 
            class={`nav-item ${currentView === 'report' ? 'active' : ''}`}
            onClick={() => {
              if (currentUser) {
                if (canReport) {
                  setCurrentView('report');
                } else {
                  showToast('Only citizens and admins can submit reports', 'error');
                }
              } else {
                showToast('Please sign in to report issues', 'info');
                setCurrentView('login');
              }
            }}
            id="nav-report"
          >
            <PlusCircle size={18} />
            <span>Report Issue</span>
          </div>

          <div 
            class={`nav-item ${currentView === 'leaderboard' ? 'active' : ''}`}
            onClick={() => setCurrentView('leaderboard')}
            id="nav-leaderboard"
          >
            <Trophy size={18} />
            <span>Leaderboard</span>
          </div>

          {currentUser ? (
            <>
              <div
                class={`nav-item ${currentView === 'profile' ? 'active' : ''}`}
                onClick={() => setCurrentView('profile')}
                id="nav-profile"
              >
                <User size={18} />
                <span>My Profile</span>
              </div>
              {['admin', 'worker'].includes(currentUser.role) && (
                <div
                  class={`nav-item ${currentView === 'login' && authMode === 'signup' ? 'active' : ''}`}
                  onClick={() => { setAuthMode('signup'); setCurrentView('login'); }}
                  id="nav-create-user"
                >
                  <UserPlus size={18} />
                  <span>Create User</span>
                </div>
              )}
            </>
          ) : (
            <div
              class={`nav-item ${currentView === 'login' ? 'active' : ''}`}
              onClick={() => setCurrentView('login')}
              id="nav-login"
            >
              <User size={18} />
              <span>Sign In / Sign Up</span>
            </div>
          )}
        </nav>

        <div class="sidebar-footer">
          <div>Community Hero v1.0</div>
          <div>Hyperlocal Solver</div>
        </div>
      </aside>

      {/* 2. Main Container Area */}
      <main class="main-content">
        
        {/* Topbar User Widget */}
        <header class="app-header">
          <div class="header-title-section">
            <h1 style={{ fontSize: '1.25rem' }}>Hyperlocal Solver</h1>
            <span class="header-tagline">Bengaluru Core Region</span>
          </div>

          {currentUser ? (
            <div class="user-profile-widget" id="user-widget">
              <div class="user-avatar">{getAvatarLabel(currentUser.avatar, currentUser.displayName)}</div>
              <div class="user-details">
                <span class="user-name">{currentUser.displayName}</span>
                <div class="user-meta-stats">
                  <span class="role-pill">{currentUser.role}</span>
                  <span class="hero-level-badge">Lvl {currentUser.level}</span>
                  <span class="hero-points-badge">★ {currentUser.points} pts</span>
                </div>
              </div>
              <button class="icon-btn" onClick={handleLogout} title="Logout">
                <LogOut size={17} />
              </button>
            </div>
          ) : (
            <button
              class="btn btn-primary"
              style={{ padding: '8px 16px', fontSize: '0.85rem' }}
              onClick={() => setCurrentView('login')}
              id="header-login-btn"
            >
              Sign In
            </button>
          )}
        </header>

        {/* ----------------------------------------------------
            LOGIN VIEW (GUEST ACCESS)
            ---------------------------------------------------- */}
        {currentView === 'login' && (
          <div class="page-container" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 'calc(100vh - 120px)' }}>
            <form class="glass-panel auth-panel" onSubmit={handleAuthSubmit} style={{ margin: '0 auto' }}>
              <div class="logo-section auth-logo">
                <div class="logo-icon"><Sparkles size={20} /></div>
                <span class="logo-text">HERO PORTAL</span>
              </div>

              {isManagedUserCreate ? (
                <div class="auth-mode-title">
                  <UserPlus size={18} />
                  <span>Create User</span>
                </div>
              ) : (
                <div class="auth-tabs">
                  <button type="button" class={`auth-tab ${authMode === 'login' ? 'active' : ''}`} onClick={() => setAuthMode('login')}>
                    <KeyRound size={16} />
                    <span>Login</span>
                  </button>
                  <button type="button" class={`auth-tab ${authMode === 'signup' ? 'active' : ''}`} onClick={() => setAuthMode('signup')}>
                    <UserPlus size={16} />
                    <span>Signup</span>
                  </button>
                </div>
              )}

              <div class="form-group">
                <label htmlFor="auth-username">Username</label>
                <input
                  id="auth-username"
                  class="form-control"
                  value={authForm.username}
                  onChange={(e) => setAuthForm(prev => ({ ...prev, username: e.target.value }))}
                  required
                />
              </div>

              {authMode === 'signup' && (
                <>
                  <div class="form-group">
                    <label htmlFor="auth-display">Display name</label>
                    <input
                      id="auth-display"
                      class="form-control"
                      value={authForm.displayName}
                      onChange={(e) => setAuthForm(prev => ({ ...prev, displayName: e.target.value }))}
                    />
                  </div>

                  {signupRoleOptions.length > 1 ? (
                    <div class="form-group">
                      <label htmlFor="auth-role">Role</label>
                      <select
                        id="auth-role"
                        class="form-control"
                        value={authForm.role}
                        onChange={(e) => setAuthForm(prev => ({ ...prev, role: e.target.value }))}
                      >
                        {signupRoleOptions.map(option => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <input type="hidden" value="citizen" readOnly />
                  )}
                </>
              )}

              <div class="form-group">
                <label htmlFor="auth-password">Password</label>
                <input
                  id="auth-password"
                  type="password"
                  class="form-control"
                  value={authForm.password}
                  onChange={(e) => setAuthForm(prev => ({ ...prev, password: e.target.value }))}
                  minLength={8}
                  required
                />
              </div>

              <button type="submit" class="btn btn-primary" style={{ width: '100%' }}>
                {isManagedUserCreate ? 'Create User' : authMode === 'signup' ? 'Create Account' : 'Login'}
              </button>
            </form>
          </div>
        )}

        {/* ----------------------------------------------------
            DASHBOARD VIEW
            ---------------------------------------------------- */}
        {currentView === 'dashboard' && (
          <div class="page-container">
            <h2 style={{ marginBottom: '24px', fontSize: '1.8rem' }}>Community Impact Dashboard</h2>

            {/* KPI Cards */}
            <div class="dashboard-grid">
              <div class="glass-panel kpi-card" style={{ '--card-accent': 'var(--color-primary)' }} id="kpi-reported">
                <div class="kpi-icon-wrapper"><ShieldAlert size={24} /></div>
                <div class="kpi-stats">
                  <span class="kpi-value">{issues.length}</span>
                  <span class="kpi-label">Total Reports</span>
                </div>
              </div>

              <div class="glass-panel kpi-card" style={{ '--card-accent': 'var(--color-warning)' }} id="kpi-pending">
                <div class="kpi-icon-wrapper"><AlertTriangle size={24} /></div>
                <div class="kpi-stats">
                  <span class="kpi-value">{issues.filter(i => i.status !== 'Resolved').length}</span>
                  <span class="kpi-label">Active Issues</span>
                </div>
              </div>

              <div class="glass-panel kpi-card" style={{ '--card-accent': 'var(--color-success)' }} id="kpi-resolved">
                <div class="kpi-icon-wrapper"><Check size={24} /></div>
                <div class="kpi-stats">
                  <span class="kpi-value">{issues.filter(i => i.status === 'Resolved').length}</span>
                  <span class="kpi-label">Issues Resolved</span>
                </div>
              </div>

              <div class="glass-panel kpi-card" style={{ '--card-accent': 'var(--color-info)' }} id="kpi-satisfaction">
                <div class="kpi-icon-wrapper"><Smile size={24} /></div>
                <div class="kpi-stats">
                  <span class="kpi-value">
                    {issues.length > 0 
                      ? Math.round((issues.filter(i => i.status === 'Resolved').length / issues.length) * 100) 
                      : 0}%
                  </span>
                  <span class="kpi-label">Resolution Rate</span>
                </div>
              </div>
            </div>

            <div class="glass-panel hotspot-panel">
              <div class="chart-header">
                <h3 class="chart-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Flame size={18} />
                  Predictive Hotspots
                </h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>Active clusters weighted by urgency</span>
              </div>
              <div class="hotspot-list">
                {hotspots.length === 0 ? (
                  <div style={{ color: 'var(--text-low)', fontSize: '0.85rem' }}>No active hotspots detected.</div>
                ) : (
                  hotspots.map(hotspot => (
                    <div key={hotspot.id} class="hotspot-row">
                      <div>
                        <div class="hotspot-title">{hotspot.topCategory}</div>
                        <div class="hotspot-meta">{hotspot.latitude}, {hotspot.longitude} • {hotspot.count} active reports • {hotspot.highPriorityCount} high priority</div>
                      </div>
                      <span class="hotspot-score">Score {hotspot.score}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Main Splits: Analytics Chart & Recent Activity */}
            <div class="dashboard-layout-split">
              <div class="glass-panel chart-section">
                <div class="chart-header">
                  <h3 class="chart-title">Issues Breakdown by Category</h3>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>Real-time Statistics</span>
                </div>
                <div class="chart-canvas-container">
                  <canvas ref={chartCanvasRef}></canvas>
                </div>
              </div>

              <div class="glass-panel recent-activity-panel">
                <h3 class="chart-title" style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
                  Live Hero Activity Feed
                </h3>
                <div class="activity-list">
                  {activityFeed.length === 0 ? (
                    <div class="activity-empty">No community activity yet.</div>
                  ) : (
                    activityFeed.map((activity) => (
                      <div class="activity-item" key={activity.id}>
                        <span class="activity-icon">{activity.icon}</span>
                        <div class="activity-desc">
                          <span class="activity-title">{activity.title}</span>
                          <span class="activity-time">{formatRelativeTime(activity.time)}{activity.status ? ` � ${activity.status}` : ''}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ----------------------------------------------------
            MAP VIEW
            ---------------------------------------------------- */}
        {currentView === 'map' && (
          <div class="map-view-container">
            {/* Filter Buttons Overlay */}
            <div class="map-filters">
              {['All', 'Infrastructure', 'Water', 'Utilities', 'Waste', 'Safety'].map(filter => (
                <button 
                  key={filter} 
                  class={`map-filter-btn ${mapFilter === filter ? 'active' : ''}`}
                  onClick={() => setMapFilter(filter)}
                >
                  {filter === 'All' ? '🌐 All' : filter}
                </button>
              ))}
            </div>

            {/* Leaflet Map Div */}
            <div ref={mapContainerRef} class="map-element" id="main-map"></div>
          </div>
        )}

        {/* ----------------------------------------------------
            REPORT VIEW
            ---------------------------------------------------- */}
        {currentView === 'report' && canReport && (
          <div class="page-container" style={{ maxWidth: '900px', margin: '0 auto' }}>
            <h2 style={{ marginBottom: '24px', fontSize: '1.8rem' }}>Report a Community Issue</h2>
            
            <div class="glass-panel">
              <form onSubmit={handleCreateIssue}>
                
                {/* Drag Drop File Upload */}
                <div class="form-group">
                  <label>Upload Proof (Photo/Video)</label>
                  <label class="file-upload-zone" id="file-uploader">
                    <input 
                      type="file" 
                      accept="image/*" 
                      style={{ display: 'none' }} 
                      onChange={handleImageChange}
                    />
                    {newImage ? (
                      <img src={newImage} alt="Uploaded Proof" class="file-upload-preview" />
                    ) : (
                      <>
                        <span class="file-upload-icon">📸</span>
                        <span class="file-upload-text">Drag & drop or click to select image proof</span>
                      </>
                    )}
                  </label>
                </div>

                {/* Title */}
                <div class="form-group">
                  <label htmlFor="issue-title">Issue Title</label>
                  <input 
                    type="text" 
                    id="issue-title"
                    class="form-control"
                    placeholder="Brief name of the problem (e.g., Water Pipe Leaking on Main St)"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    required
                  />
                </div>

                {/* Description & AI Button */}
                <div class="form-group">
                  <label htmlFor="issue-desc">Detailed Description</label>
                  <textarea 
                    id="issue-desc"
                    class="form-control"
                    rows="4"
                    placeholder="Provide details about the issue. Our AI engine will read this to auto-fill category and priority options below."
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    required
                  ></textarea>

                  <div style={{ marginTop: '12px', display: 'flex', gap: '12px', alignItems: 'center' }}>
                    <button 
                      type="button" 
                      class="btn btn-secondary" 
                      style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                      onClick={handleAIAnalyze}
                      disabled={isAnalyzing}
                      id="ai-analyze-btn"
                    >
                      <Sparkles size={14} style={{ color: 'var(--color-info)' }} />
                      <span>AI Auto-Fill Selection</span>
                    </button>
                    {isAnalyzing && (
                      <div class="ai-loader-container">
                        <div class="ai-spinner"></div>
                        <span>AI Engine examining text...</span>
                      </div>
                    )}
                  </div>

                  {aiSuggestion && (
                    <div class="ai-suggestion-box">
                      <div class="ai-suggestion-header">
                        <Sparkles size={14} />
                        <span>AI Suggestion Engine (Confidence: {Math.round(aiSuggestion.confidence * 100)}%)</span>
                      </div>
                      <div class="ai-suggestion-body">
                        {aiSuggestion.explanation}
                      </div>
                    </div>
                  )}
                </div>

                {/* Category & Priority Row */}
                <div class="form-row">
                  <div class="form-group">
                    <label htmlFor="issue-cat">Category</label>
                    <select 
                      id="issue-cat"
                      class="form-control"
                      value={newCat}
                      onChange={(e) => setNewCat(e.target.value)}
                    >
                      <option value="Infrastructure">Infrastructure</option>
                      <option value="Water & Sanitation">Water & Sanitation</option>
                      <option value="Utilities & Energy">Utilities & Energy</option>
                      <option value="Waste Management">Waste Management</option>
                      <option value="Public Safety">Public Safety</option>
                    </select>
                  </div>

                  <div class="form-group">
                    <label htmlFor="issue-priority">Suggested Priority</label>
                    <select 
                      id="issue-priority"
                      class="form-control"
                      value={newPriority}
                      onChange={(e) => setNewPriority(e.target.value)}
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                    </select>
                  </div>
                </div>

                {/* Map Geolocation Selector */}
                <div class="form-group">
                  <label>Point the exact location on the Map</label>
                  <div style={{ height: '220px', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)', marginBottom: '10px' }}>
                    <div ref={reportMapContainerRef} style={{ height: '100%', width: '100%' }}></div>
                  </div>
                  <div class="form-row">
                    <div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>Latitude:</span>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-med)', marginLeft: '8px' }}>{newLat}</span>
                    </div>
                    <div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>Longitude:</span>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-med)', marginLeft: '8px' }}>{newLng}</span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
                  <button type="button" class="btn btn-secondary" onClick={() => setCurrentView('dashboard')}>Cancel</button>
                  <button type="submit" class="btn btn-primary" id="submit-report-btn">Submit Report</button>
                </div>

              </form>
            </div>
          </div>
        )}

        {/* ----------------------------------------------------
            LEADERBOARD VIEW
            ---------------------------------------------------- */}
        {currentView === 'leaderboard' && (
          <div class="page-container" style={{ maxWidth: '800px', margin: '0 auto' }}>
            <h2 style={{ marginBottom: '24px', fontSize: '1.8rem', textAlign: 'center' }}>Community Hero Leaderboard</h2>

            {/* Podium */}
            {leaderboard.length >= 3 && (
              <div class="leaderboard-podium">
                {/* 2nd place */}
                <div class="podium-spot second">
                  <div class="podium-avatar">{getAvatarLabel(leaderboard[1].avatar, leaderboard[1].displayName)}</div>
                  <div class="podium-bar">
                    <span class="podium-rank">2</span>
                    <span class="podium-name">{leaderboard[1].displayName}</span>
                    <span class="podium-points">{leaderboard[1].points} pts</span>
                  </div>
                </div>

                {/* 1st place */}
                <div class="podium-spot first">
                  <div class="podium-avatar">
                    <span class="podium-crown">👑</span>
                    {getAvatarLabel(leaderboard[0].avatar, leaderboard[0].displayName)}
                  </div>
                  <div class="podium-bar">
                    <span class="podium-rank">1</span>
                    <span class="podium-name">{leaderboard[0].displayName}</span>
                    <span class="podium-points">{leaderboard[0].points} pts</span>
                  </div>
                </div>

                {/* 3rd place */}
                <div class="podium-spot third">
                  <div class="podium-avatar">{getAvatarLabel(leaderboard[2].avatar, leaderboard[2].displayName)}</div>
                  <div class="podium-bar">
                    <span class="podium-rank">3</span>
                    <span class="podium-name">{leaderboard[2].displayName}</span>
                    <span class="podium-points">{leaderboard[2].points} pts</span>
                  </div>
                </div>
              </div>
            )}

            {/* Scrollable list */}
            <div class="glass-panel leaderboard-table-panel">
              <table class="leaderboard-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>User</th>
                    <th>Hero Level</th>
                    <th>Points</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((user, idx) => (
                    <tr key={user.username} style={user.username === currentUser?.username ? { background: 'rgba(99, 102, 241, 0.05)' } : {}}>
                      <td style={{ fontWeight: '700' }}>#{idx + 1}</td>
                      <td>
                        <div class="leaderboard-row-user">
                          <span class="leaderboard-row-avatar">{getAvatarLabel(user.avatar, user.displayName)}</span>
                          <span style={{ fontWeight: '500' }}>{user.displayName}</span>
                          {user.username === currentUser?.username && (
                            <span style={{ fontSize: '0.75rem', background: 'var(--color-primary)', padding: '2px 6px', borderRadius: '4px', color: 'white' }}>YOU</span>
                          )}
                        </div>
                      </td>
                      <td style={{ color: 'var(--color-info)', fontWeight: '600' }}>Level {user.level}</td>
                      <td style={{ color: 'var(--color-warning)', fontWeight: '700' }}>{user.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ----------------------------------------------------
            MY PROFILE VIEW
            ---------------------------------------------------- */}
        {currentView === 'profile' && currentUser && (
          <div class="page-container" style={{ maxWidth: '800px', margin: '0 auto' }}>
            <h2 style={{ marginBottom: '24px', fontSize: '1.8rem' }}>Hero Dashboard</h2>

            {/* Hero Summary Panel */}
            <div class="glass-panel" style={{ display: 'flex', gap: '30px', alignItems: 'center', marginBottom: '32px' }}>
              <div class="profile-avatar">
                {getAvatarLabel(currentUser.avatar, currentUser.displayName)}
              </div>
              <div style={{ flexGrow: 1 }}>
                <h3 style={{ fontSize: '1.5rem', marginBottom: '6px' }}>{currentUser.displayName}</h3>
                <div style={{ color: 'var(--color-info)', fontWeight: '600', marginBottom: '12px' }}>Level {currentUser.level} Community Savior</div>
                <div style={{ display: 'flex', gap: '24px' }}>
                  <div>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-low)', display: 'block', textTransform: 'uppercase' }}>Hero Score</span>
                    <span style={{ fontSize: '1.3rem', fontWeight: '700', color: 'var(--color-warning)' }}>{currentUser.points} Points</span>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-low)', display: 'block', textTransform: 'uppercase' }}>Resolved</span>
                    <span style={{ fontSize: '1.3rem', fontWeight: '700', color: 'var(--color-success)' }}>{currentUser.completedIssuesCount} Issues</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Badges Grid */}
            <div class="badges-section">
              <h3 style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>Badges & Achievements</h3>
              
              <div class="badges-grid">
                {currentUser.badges.map(badge => (
                  <div key={badge.id} class="badge-card">
                    <div class="badge-icon-box">
                      <span>{badge.icon}</span>
                    </div>
                    <span class="badge-name">{badge.name}</span>
                    <span class="badge-desc">{badge.description}</span>
                  </div>
                ))}

                {/* Locked Badges for visual completeness */}
                <div class="badge-card" style={{ opacity: 0.45 }}>
                  <div class="badge-icon-box">🔒</div>
                  <span class="badge-name">Green Thumb</span>
                  <span class="badge-desc">Resolve 3 water or sanitation issues.</span>
                </div>

                <div class="badge-card" style={{ opacity: 0.45 }}>
                  <div class="badge-icon-box">🔒</div>
                  <span class="badge-name">Citizen Patrol</span>
                  <span class="badge-desc">Provide 10 community verifications.</span>
                </div>
              </div>
            </div>
          </div>
        )}

      </main>

      {/* ----------------------------------------------------
          ISSUE DETAIL MODAL
          ---------------------------------------------------- */}
      {selectedIssue && (
        <div class="modal-overlay" onClick={() => setSelectedIssue(null)}>
          <div class="modal-content" onClick={(e) => e.stopPropagation()}>
            <button class="modal-close-btn" onClick={() => setSelectedIssue(null)}>
              <X size={18} />
            </button>

            {/* Issue Header */}
            <div class="modal-issue-header">
              <div class="modal-issue-badge-row">
                <span class={`map-popup-category cat-${selectedIssue.category.split(' ')[0]}`}>
                  {getCategoryConfig(selectedIssue.category).emoji} {selectedIssue.category}
                </span>
                <span class={`map-popup-status status-${selectedIssue.status}`}>
                  {selectedIssue.status}
                </span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>
                  Ref: {selectedIssue.id}
                </span>
              </div>
              <h2 class="modal-issue-title">{selectedIssue.title}</h2>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-low)', marginTop: '4px' }}>
                Reported by @{selectedIssue.reporter} • {new Date(selectedIssue.createdAt).toLocaleDateString()}
              </div>
            </div>

            {/* Details Layout splits */}
            <div class="modal-issue-grid">
              
              {/* Left Column: Description, Progress, comments */}
              <div class="issue-detail-main">
                <div>
                  <h4 style={{ color: 'var(--text-low)', fontSize: '0.85rem', textTransform: 'uppercase', marginBottom: '6px' }}>Description</h4>
                  <p style={{ color: 'var(--text-med)', fontSize: '0.95rem' }}>{selectedIssue.description}</p>
                </div>

                {/* Progress Visual Tracker */}
                <div>
                  <h4 style={{ color: 'var(--text-low)', fontSize: '0.85rem', textTransform: 'uppercase', marginBottom: '12px' }}>Consensus Timeline</h4>
                  <div class="issue-progress-timeline">
                    <div class={`timeline-step ${['Reported', 'Verified', 'In Progress', 'Resolved'].includes(selectedIssue.status) ? 'active' : ''} ${selectedIssue.status !== 'Reported' ? 'completed' : ''}`}>
                      <div class="timeline-dot">📢</div>
                      <span>Reported</span>
                    </div>

                    <div class={`timeline-step ${['Verified', 'In Progress', 'Resolved'].includes(selectedIssue.status) ? 'active' : ''} ${!['Reported', 'Verified'].includes(selectedIssue.status) ? 'completed' : ''}`}>
                      <div class="timeline-dot">✓</div>
                      <span>Verified</span>
                    </div>

                    <div class={`timeline-step ${['In Progress', 'Resolved'].includes(selectedIssue.status) ? 'active' : ''} ${selectedIssue.status === 'Resolved' ? 'completed' : ''}`}>
                      <div class="timeline-dot">⚙️</div>
                      <span>In Progress</span>
                    </div>

                    <div class={`timeline-step ${selectedIssue.status === 'Resolved' ? 'active completed' : ''}`}>
                      <div class="timeline-dot">🎉</div>
                      <span>Resolved</span>
                    </div>
                  </div>
                </div>

                {/* Resolution Summary (If Resolved) */}
                {selectedIssue.status === 'Resolved' && selectedIssue.resolution && (
                  <div class="resolution-report">
                    <div class="resolution-header">
                      <Check size={16} />
                      <span>Resolution Proof (Public Ledger)</span>
                    </div>
                    <div style={{ fontSize: '0.85rem', color: '#a7f3d0' }}>
                      <p style={{ marginBottom: '8px' }}><strong>Worker Actions:</strong> {selectedIssue.resolution.notes}</p>
                      <span style={{ fontSize: '0.75rem', opacity: 0.8 }}>
                        Resolved by @{selectedIssue.resolution.resolvedBy} on {new Date(selectedIssue.resolution.resolvedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                )}

                {/* Verification Panel (Voting) if active */}
                {selectedIssue.status !== 'Resolved' && (
                  currentUser ? (
                    canValidate && (
                      <div class="glass-panel" style={{ background: 'rgba(255,255,255,0.01)', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <h5 style={{ fontWeight: '600' }}>Verify this problem?</h5>
                          <p style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>
                            {selectedIssue.upvoteCount} verifications • {selectedIssue.fakeFlagCount || 0} fake flags
                          </p>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <button
                            class={`btn ${selectedIssue.upvotes.includes(currentUser?.username) ? 'btn-secondary' : 'btn-primary'}`}
                            onClick={() => handleVerify(selectedIssue.id)}
                            style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                            id="verify-issue-btn"
                          >
                            <ThumbsUp size={14} />
                            <span>{selectedIssue.upvotes.includes(currentUser?.username) ? 'Withdraw Vote' : 'I Verify This'}</span>
                          </button>
                          <button
                            class={`btn ${selectedIssue.fakeFlags?.includes(currentUser?.username) ? 'btn-secondary' : 'btn-danger'}`}
                            onClick={() => handleFlagFake(selectedIssue.id)}
                            style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                            id="flag-fake-btn"
                          >
                            <ShieldAlert size={14} />
                            <span>{selectedIssue.fakeFlags?.includes(currentUser?.username) ? 'Remove Flag' : 'Flag as Fake'}</span>
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <div class="glass-panel" style={{ background: 'rgba(255,255,255,0.01)', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <h5 style={{ fontWeight: '600' }}>Problem Verification</h5>
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>
                          {selectedIssue.upvoteCount} verifications • {selectedIssue.fakeFlagCount || 0} fake flags
                        </p>
                      </div>
                      <button
                        class="btn btn-secondary"
                        onClick={() => { setSelectedIssue(null); setCurrentView('login'); }}
                        style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                      >
                        Sign in to verify / flag
                      </button>
                    </div>
                  )
                )}

                {selectedIssue.status === 'Resolved' && (
                  currentUser ? (
                    canValidate && (
                      <div class="glass-panel" style={{ background: 'rgba(16,185,129,0.03)', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <h5 style={{ fontWeight: '600' }}>Confirm this was resolved?</h5>
                          <p style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>
                            {selectedIssue.resolvedConfirmationCount || 0} citizens confirmed the closure.
                          </p>
                        </div>
                        <button
                          class={`btn ${selectedIssue.resolvedConfirmations?.includes(currentUser?.username) ? 'btn-secondary' : 'btn-success'}`}
                          onClick={() => handleConfirmResolved(selectedIssue.id)}
                          style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                          id="confirm-resolved-btn"
                        >
                          <Check size={14} />
                          <span>{selectedIssue.resolvedConfirmations?.includes(currentUser?.username) ? 'Undo Confirm' : 'Confirm Resolved'}</span>
                        </button>
                      </div>
                    )
                  ) : (
                    <div class="glass-panel" style={{ background: 'rgba(16,185,129,0.03)', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <h5 style={{ fontWeight: '600' }}>Resolution Consensus</h5>
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-low)' }}>
                          {selectedIssue.resolvedConfirmationCount || 0} citizens confirmed the closure.
                        </p>
                      </div>
                      <button
                        class="btn btn-secondary"
                        onClick={() => { setSelectedIssue(null); setCurrentView('login'); }}
                        style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                      >
                        Sign in to confirm resolved
                      </button>
                      </div>
                    )
                )}

                {/* Discussion Thread */}
                <div class="comments-container">
                  <h4 style={{ color: 'var(--text-low)', fontSize: '0.85rem', textTransform: 'uppercase', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                    Community Chat ({selectedIssue.comments.length})
                  </h4>

                  <div class="comments-feed">
                    {selectedIssue.comments.length === 0 ? (
                      <div style={{ color: 'var(--text-low)', fontSize: '0.85rem', textAlign: 'center', padding: '12px' }}>No comments yet. Start the coordination!</div>
                    ) : (
                      selectedIssue.comments.map(c => (
                        <div key={c.id} class="comment-bubble">
                          <div class="comment-header">
                            <span class="comment-user">@{c.user}</span>
                            <span class="comment-time">{new Date(c.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                          </div>
                          <div class="comment-text">{c.text}</div>
                        </div>
                      ))
                    )}
                  </div>

                  {currentUser ? (
                    <form onSubmit={handleAddComment} class="comment-input-area">
                      <input
                        type="text"
                        class="form-control"
                        placeholder="Ask a question or offer to coordinate repair..."
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        required
                        id="comment-input"
                      />
                      <button type="submit" class="btn btn-primary" style={{ padding: '0 16px' }} id="comment-submit-btn">
                        <Send size={14} />
                      </button>
                    </form>
                  ) : (
                    <div style={{ marginTop: '16px', fontSize: '0.85rem', color: 'var(--text-low)', textAlign: 'center', background: 'rgba(255,255,255,0.01)', padding: '12px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                      Please <span style={{ color: 'var(--color-primary)', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => { setSelectedIssue(null); setCurrentView('login'); }}>login</span> to participate in the community discussion.
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Photos, Worker Operations */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <h4 style={{ color: 'var(--text-low)', fontSize: '0.85rem', textTransform: 'uppercase', marginBottom: '8px' }}>Visual Proof</h4>
                  <div style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)', height: '220px', background: '#090d16', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {selectedIssue.image && selectedIssue.image.startsWith('data:image') ? (
                      <img src={selectedIssue.image} alt="Issue Proof" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <span style={{ fontSize: '3rem' }}>{getCategoryConfig(selectedIssue.category).emoji}</span>
                    )}
                  </div>
                </div>

                {/* Worker/Admin Control - Resolve Box */}
                {selectedIssue.status !== 'Resolved' && canClose && (
                  <div class="glass-panel" style={{ border: '1px dashed rgba(16, 185, 129, 0.4)', background: 'rgba(16, 185, 129, 0.02)' }}>
                    <h4 style={{ color: 'var(--color-success)', fontSize: '0.9rem', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>🛠️</span>
                      <span>Worker Resolution Panel</span>
                    </h4>
                    <form onSubmit={handleResolve}>
                      <div class="form-group" style={{ marginBottom: '12px' }}>
                        <textarea 
                          class="form-control" 
                          rows="3" 
                          placeholder="Describe the actions taken to repair this issue..."
                          value={resNotes}
                          onChange={(e) => setResNotes(e.target.value)}
                          required
                          id="resolve-notes-input"
                        ></textarea>
                      </div>
                      <button type="submit" class="btn btn-success" style={{ width: '100%', padding: '10px' }} id="resolve-submit-btn">
                        Mark Problem Solved
                      </button>
                    </form>
                  </div>
                )}
              </div>

            </div>

          </div>
        </div>
      )}

    </div>
  );
}
