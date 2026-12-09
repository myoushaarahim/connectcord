import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import MicrophoneTest from "./components/MicrophoneTest";
import VoiceCallTest from "./components/VoiceCallTest";
import { sounds } from "./utils/audioEffects";
import './App.css';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');

const resolveMediaUrl = (url) => {
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
};

const COMPOSER_EMOJIS = [
  '😀', '😂', '🥰', '😎', '🤔', '🙌',
  '👍', '👎', '🔥', '✨', '🎉', '❤️',
  '💯', '🚀', '👀', '👏', '🙏', '😮',
  '😢', '😅', '🤝', '💡', '⚡', '🎵',
];

const ROLE_RANK = { owner: 4, admin: 3, moderator: 2, member: 1 };

const getMemberRoleInWorkspace = (workspace, userId) => {
  if (!workspace || !userId) return 'member';
  const uid = String(userId);
  if (String(workspace.owner?._id || workspace.owner) === uid) return 'owner';
  const entry = (workspace.memberRoles || []).find(
    (r) => String(r?.user?._id || r?.user) === uid
  );
  return entry?.role || 'member';
};

const formatDayLabel = (isoDate) => {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'TODAY';
  if (date.toDateString() === yesterday.toDateString()) return 'YESTERDAY';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase();
};

const renderMessageText = (text, myUsername) => {
  if (!text) return null;
  const parts = text.split(/(@[a-zA-Z0-9_.-]{2,32})/g);
  const myHandle = myUsername ? `@${myUsername.toLowerCase()}` : '';
  return parts.map((part, idx) => {
    if (part.startsWith('@') && part.length > 2) {
      const isMe = myHandle && part.toLowerCase() === myHandle;
      return (
        <span key={idx} className={`mention-pill ${isMe ? 'mention-me' : ''}`}>
          {part}
        </span>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
};

const Icon = ({ name, size = 18 }) => {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  const paths = {
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    hash: <><path d="M5 9h14M4 15h14M10 3 8 21M16 3l-2 18" /></>,
    volume: <><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.1 1.8-1.8 3.1-2.1-.5a8 8 0 0 1-1.6.9l-.6 2.1h-3.6l-.6-2.1a8 8 0 0 1-1.6-.9l-2.1.5-1.8-3.1 1.1-1.8a7 7 0 0 1 0-1.9l-1.1-1.8 1.8-3.1 2.1.5a8 8 0 0 1 1.6-.9l.6-2.1h3.6l.6 2.1a8 8 0 0 1 1.6.9l2.1-.5 1.8 3.1-1.1 1.8a7 7 0 0 1 0 1.9Z" transform="translate(0 -2) scale(1 .92)" /></>,
    paperclip: <><path d="m21 11.5-8.5 8.5a5 5 0 0 1-7-7L14 4.5a3.5 3.5 0 0 1 5 5L9.5 19" /></>,
    smile: <><circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></>,
    send: <><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></>,
    video: <><rect x="3" y="5" width="13" height="14" rx="3" /><path d="m16 10 5-3v10l-5-3" /></>,
    phone: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.8a2 2 0 0 1-.6 1.9L7.1 10.3a16 16 0 0 0 6.6 6.6l1.9-1.9a2 2 0 0 1 1.9-.6l2.8.5a2 2 0 0 1 1.7 2Z" />,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    inbox: <><path d="M4 4h16l2 11v5H2v-5L4 4Z" /><path d="M2 15h6l2 2h4l2-2h6" /></>,
    sparkle: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3Z" /><path d="m19 14 1.2 2.8L23 18l-2.8 1.2L19 22l-1.2-2.8L15 18l2.8-1.2L19 14Z" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
    user: <><circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" /></>,
    compass: <><circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" fill="currentColor" fillOpacity="0.2" /></>,
    trash: <><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></>,
    reply: <><polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" /></>,
    edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
    pin: <><line x1="12" y1="17" x2="12" y2="22" /><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" /></>,
    leave: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>,
    refresh: <><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></>,
  };
  return <svg {...common}>{paths[name] || paths.sparkle}</svg>;
};

function App() {
  const [viewMode, setViewMode] = useState('workspace'); // 'workspace' | 'dms'
  const [activeChannel, setActiveChannel] = useState('general');
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');
  const [showChannelSearch, setShowChannelSearch] = useState(false);

  // Replies, inline edits & pins
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [pinnedMessages, setPinnedMessages] = useState([]);
  const [showPinsPopover, setShowPinsPopover] = useState(false);

  // Real-time & notifications
  const socketRef = useRef(null);
  const [realtimeStatus, setRealtimeStatus] = useState('disconnected');
  const [sseStatus, setSseStatus] = useState('disconnected');
  const [notifications, setNotifications] = useState([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadByChannel, setUnreadByChannel] = useState({});
  const [showNotifications, setShowNotifications] = useState(false);
  const [muteChimes, setMuteChimes] = useState(() => sounds.isMuted());
  const [desktopAlerts, setDesktopAlerts] = useState(() => {
    return typeof Notification !== 'undefined' && Notification.permission === 'granted' && localStorage.getItem('connectcord_desktop_alerts') === 'true';
  });

  const [typingUsers, setTypingUsers] = useState([]);
  const typingTimerRef = useRef(null);
  const [userStatuses, setUserStatuses] = useState({});
  const [voiceOccupancy, setVoiceOccupancy] = useState({});

  const [workspaces, setWorkspaces] = useState([]);
  const [activeWorkspace, setActiveWorkspace] = useState(null);
  const [myWorkspaceRole, setMyWorkspaceRole] = useState('member');
  const activeWorkspaceRef = useRef(null);
  const currentChannelRef = useRef(null);
  const [channelItems, setChannelItems] = useState([]);
  const [workspaceMembers, setWorkspaceMembers] = useState([]);

  const messagesEndRef = useRef(null);
  const searchInputRef = useRef(null);
  const composerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const notificationsRef = useRef(null);
  const headerMenuRef = useRef(null);
  const pinsPopoverRef = useRef(null);
  const emojiPickerRef = useRef(null);

  // Direct messaging state
  const [registeredUsers, setRegisteredUsers] = useState([]);
  const [dmConversations, setDmConversations] = useState([]);
  const [activeDMUser, setActiveDMUser] = useState(null);
  const [activeDMChannel, setActiveDMChannel] = useState(null);

  // File attachments & drag-drop state
  const fileInputRef = useRef(null);
  const [pendingAttachment, setPendingAttachment] = useState(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);

  const [loadingMessages, setLoadingMessages] = useState(false);
  const [query, setQuery] = useState('');
  const [showDetails, setShowDetails] = useState(() => window.innerWidth > 900);
  const [callMode, setCallMode] = useState(null); // 'voice' | 'video' | null
  const [showNewChat, setShowNewChat] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [actionModal, setActionModal] = useState(null); // 'create-workspace' | 'edit-workspace' | 'join-workspace' | 'create-channel' | null
  const [actionForm, setActionForm] = useState({ name: '', description: '', inviteCode: '', type: 'text' });
  const [actionBusy, setActionBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [authMode, setAuthMode] = useState('');
  const [auth, setAuth] = useState({ username: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);

  // Profile options & account editing state
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [profileForm, setProfileForm] = useState({ username: '', bio: '' });
  const [profileBusy, setProfileBusy] = useState(false);
  const [showMicModal, setShowMicModal] = useState(false);
  const [userCustomStatus, setUserCustomStatus] = useState(() => {
    const saved = localStorage.getItem('connectcord_status');
    return ['online', 'idle', 'dnd', 'offline'].includes(saved) ? saved : 'online';
  });
  const profileMenuRef = useRef(null);

  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('connectcord_user') || 'null'); } catch { return null; }
  });

  useEffect(() => { activeWorkspaceRef.current = activeWorkspace; }, [activeWorkspace]);

  // Only scroll to bottom when newest message changes or typing indicator changes (not when loading older history)
  const lastMessageId = messages[messages.length - 1]?.id || null;
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lastMessageId, typingUsers.length]);

  const token = () => localStorage.getItem('token');
  const api = async (path, options = {}) => {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Request failed');
    return data;
  };

  const notify = (text) => {
    setToast(text);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2800);
  };

  const closeAllPopovers = () => {
    setShowProfileMenu(false);
    setShowNotifications(false);
    setShowHeaderMenu(false);
    setShowPinsPopover(false);
    setShowEmojiPicker(false);
  };

  const updateMyStatus = (nextStatus, label) => {
    setUserCustomStatus(nextStatus);
    localStorage.setItem('connectcord_status', nextStatus);
    socketRef.current?.emit('presence:update', nextStatus);
    notify(`Status set to ${label}`);
  };

  const toggleMuteChimes = () => {
    const next = !muteChimes;
    sounds.setMuted(next);
    setMuteChimes(next);
    notify(next ? 'Notification chimes muted' : 'Notification chimes unmuted');
  };

  const toggleDesktopAlerts = async () => {
    if (typeof Notification === 'undefined') {
      notify('Browser desktop notifications are not supported here.');
      return;
    }
    if (desktopAlerts) {
      setDesktopAlerts(false);
      localStorage.setItem('connectcord_desktop_alerts', 'false');
      notify('Desktop alerts turned off');
      return;
    }
    const perm = Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();
    if (perm === 'granted') {
      setDesktopAlerts(true);
      localStorage.setItem('connectcord_desktop_alerts', 'true');
      notify('Desktop alerts enabled');
    } else {
      notify('Browser notification permission was denied');
    }
  };

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (showProfileMenu && profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setShowProfileMenu(false);
      }
      if (showNotifications && notificationsRef.current && !notificationsRef.current.contains(e.target)) {
        setShowNotifications(false);
      }
      if (showHeaderMenu && headerMenuRef.current && !headerMenuRef.current.contains(e.target)) {
        setShowHeaderMenu(false);
      }
      if (showPinsPopover && pinsPopoverRef.current && !pinsPopoverRef.current.contains(e.target)) {
        setShowPinsPopover(false);
      }
      if (showEmojiPicker && emojiPickerRef.current && !emojiPickerRef.current.contains(e.target)) {
        setShowEmojiPicker(false);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [showProfileMenu, showNotifications, showHeaderMenu, showPinsPopover, showEmojiPicker]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === 'Escape') {
        closeAllPopovers();
        setShowAccountModal(false);
        setShowMicModal(false);
        setShowNewChat(false);
        setActionModal(null);
        setAuthMode('');
        setLightboxImage(null);
        setEditingMessageId(null);
        setReplyingTo(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleLogout = () => {
    if (window.confirm("Are you sure you want to sign out of ConnectCord?")) {
      localStorage.removeItem('token');
      localStorage.removeItem('connectcord_user');
      setUser(null);
      setCallMode(null);
      setViewMode('workspace');
      setActiveWorkspace(null);
      setMyWorkspaceRole('member');
      setActiveChannel(null);
      setActiveDMUser(null);
      setActiveDMChannel(null);
      setWorkspaces([]);
      setChannelItems([]);
      setWorkspaceMembers([]);
      setRegisteredUsers([]);
      setDmConversations([]);
      setMessages([]);
      setPinnedMessages([]);
      setNotifications([]);
      setUnreadNotifications(0);
      setUnreadByChannel({});
      setVoiceOccupancy({});
      setUserStatuses({});
      setPendingAttachment(null);
      setReplyingTo(null);
      setEditingMessageId(null);
      setQuery('');
      setChannelSearch('');
      setShowChannelSearch(false);
      closeAllPopovers();
      setShowAccountModal(false);
      setActionModal(null);
      notify('Signed out successfully.');
      sounds.playLeaveSound();
    }
  };

  // Draggable sidebar state
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem('connectcord_sidebar_width');
    return saved ? Math.max(180, Math.min(480, parseInt(saved, 10))) : 274;
  });
  const [detailsWidth, setDetailsWidth] = useState(() => {
    const saved = localStorage.getItem('connectcord_details_width');
    return saved ? Math.max(200, Math.min(480, parseInt(saved, 10))) : 286;
  });
  const [isDraggingSidebar, setIsDraggingSidebar] = useState(false);
  const [isDraggingDetails, setIsDraggingDetails] = useState(false);

  useEffect(() => {
    localStorage.setItem('connectcord_sidebar_width', String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem('connectcord_details_width', String(detailsWidth));
  }, [detailsWidth]);

  const startSidebarResize = (e) => {
    e.preventDefault();
    setIsDraggingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidth;

    const onMouseMove = (moveEvent) => {
      const delta = moveEvent.clientX - startX;
      setSidebarWidth(Math.max(180, Math.min(480, startWidth + delta)));
    };

    const onMouseUp = () => {
      setIsDraggingSidebar(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const startDetailsResize = (e) => {
    e.preventDefault();
    setIsDraggingDetails(true);
    const startX = e.clientX;
    const startWidth = detailsWidth;

    const onMouseMove = (moveEvent) => {
      const delta = startX - moveEvent.clientX;
      setDetailsWidth(Math.max(200, Math.min(480, startWidth + delta)));
    };

    const onMouseUp = () => {
      setIsDraggingDetails(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Derive active channel & permissions
  const currentChannel = useMemo(() => {
    if (viewMode === 'dms') return activeDMChannel || null;
    if (!activeChannel) return null;
    return channelItems.find(c => c.name === activeChannel) || null;
  }, [viewMode, activeDMChannel, channelItems, activeChannel]);

  useEffect(() => {
    currentChannelRef.current = currentChannel;
    if (currentChannel?._id) {
      setUnreadByChannel(prev => {
        if (!prev[currentChannel._id]) return prev;
        const next = { ...prev };
        delete next[currentChannel._id];
        return next;
      });
    }
  }, [currentChannel]);

  const effectiveRole = useMemo(() => {
    if (!user || !activeWorkspace) return 'member';
    return myWorkspaceRole || getMemberRoleInWorkspace(activeWorkspace, user.id);
  }, [user, activeWorkspace, myWorkspaceRole]);

  const canManageWorkspace = effectiveRole === 'owner' || effectiveRole === 'admin';
  const canManageChannels = effectiveRole === 'owner' || effectiveRole === 'admin';
  const canModerate = effectiveRole === 'owner' || effectiveRole === 'admin' || effectiveRole === 'moderator';

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return registeredUsers;
    return registeredUsers.filter(u =>
      u.username.toLowerCase().includes(q) ||
      (u.email && u.email.toLowerCase().includes(q))
    );
  }, [registeredUsers, query]);

  const filteredChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return channelItems;
    return channelItems.filter(c => c.name.toLowerCase().includes(q));
  }, [channelItems, query]);

  const textChannels = useMemo(
    () => filteredChannels.filter(c => c.type !== 'voice'),
    [filteredChannels]
  );
  const voiceChannels = useMemo(
    () => filteredChannels.filter(c => c.type === 'voice'),
    [filteredChannels]
  );
  const totalTextChannelsCount = useMemo(
    () => channelItems.filter(c => c.type !== 'voice').length,
    [channelItems]
  );

  // Merge active DM previews onto registered users list so recent conversations appear first with previews
  const dmMetaByUserId = useMemo(() => {
    const map = {};
    for (const dm of dmConversations) {
      if (dm.recipient?.id) {
        map[String(dm.recipient.id)] = dm;
      }
    }
    return map;
  }, [dmConversations]);

  const sortedFilteredUsers = useMemo(() => {
    return [...filteredUsers].sort((a, b) => {
      const dmA = dmMetaByUserId[String(a.id)];
      const dmB = dmMetaByUserId[String(b.id)];
      if (dmA && dmB) return new Date(dmB.updatedAt || 0) - new Date(dmA.updatedAt || 0);
      if (dmA) return -1;
      if (dmB) return 1;
      return a.username.localeCompare(b.username);
    });
  }, [filteredUsers, dmMetaByUserId]);

  const getUserStatus = (uid) => {
    if (!uid) return 'offline';
    if (user && String(uid) === String(user.id)) return userCustomStatus;
    return userStatuses[String(uid)] || 'offline';
  };

  const getStatusLabel = (st) => {
    if (st === 'online') return 'Online now';
    if (st === 'idle') return 'Away';
    if (st === 'dnd') return 'Do Not Disturb';
    return 'Offline';
  };

  const formatMessageItem = (m) => {
    const username = m.author?.username || 'Unknown';
    const mine = String(m.author?._id) === String(user?.id);
    return {
      id: m._id,
      authorId: m.author?._id,
      author: username,
      initials: username.slice(0, 2).toUpperCase(),
      color: mine ? 'orange' : 'peach',
      time: new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: m.createdAt,
      editedAt: m.editedAt || null,
      pinned: Boolean(m.pinned),
      replyTo: m.replyTo || null,
      text: m.content,
      attachments: m.attachments || [],
      mine,
      reactions: m.reactions || [],
    };
  };

  const visibleMessages = useMemo(() => {
    const q = channelSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        (m.text && m.text.toLowerCase().includes(q)) ||
        (m.author && m.author.toLowerCase().includes(q))
    );
  }, [messages, channelSearch]);

  const messagesTodayCount = useMemo(() => {
    const todayStr = new Date().toDateString();
    return messages.filter(m => m.createdAt && new Date(m.createdAt).toDateString() === todayStr).length;
  }, [messages]);

  const refreshDMs = () => {
    if (!user || !token()) return;
    api('/api/messages/dms')
      .then(data => setDmConversations(data.dms || []))
      .catch(() => {});
  };

  const refreshActiveWorkspace = (wsId) => {
    if (!wsId || !token()) return;
    api(`/api/workspaces/${wsId}`)
      .then(data => {
        if (String(activeWorkspaceRef.current?._id) === String(wsId)) {
          if (data.workspace) {
            setActiveWorkspace(data.workspace);
            setWorkspaces(prev => prev.map(w => String(w._id) === String(wsId) ? { ...w, ...data.workspace } : w));
          }
          setChannelItems(data.channels || []);
          if (data.workspace?.members) setWorkspaceMembers(data.workspace.members);
          if (data.myRole) setMyWorkspaceRole(data.myRole);
        }
      })
      .catch(() => {});
  };

  // Restore session on load
  useEffect(() => {
    const savedToken = localStorage.getItem('token');
    if (!savedToken) return;

    fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${savedToken}` },
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Session expired');
        return data.user;
      })
      .then(currentUser => {
        localStorage.setItem('connectcord_user', JSON.stringify(currentUser));
        setUser(currentUser);
      })
      .catch(() => {
        localStorage.removeItem('token');
        localStorage.removeItem('connectcord_user');
        setUser(null);
      });
  }, []);

  // Fetch registered users & DM conversations whenever signed in
  useEffect(() => {
    if (!user || !token()) {
      setRegisteredUsers([]);
      setDmConversations([]);
      return;
    }
    api('/api/auth/users')
      .then(data => setRegisteredUsers(data.users || []))
      .catch(() => {});
    refreshDMs();
  }, [user, viewMode]);

  // Open or create DM channel when activeDMUser changes
  useEffect(() => {
    if (!user || !token() || viewMode !== 'dms') return;
    if (!activeDMUser) {
      setActiveDMChannel(null);
      return;
    }
    api(`/api/messages/dm/${activeDMUser.id}`)
      .then(data => {
        setActiveDMChannel(data.channel);
        refreshDMs();
      })
      .catch(err => notify(err.message));
  }, [activeDMUser, viewMode, user]);

  // Keep one authenticated Socket.IO connection while signed in
  useEffect(() => {
    if (!user || !token()) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setRealtimeStatus('disconnected');
      setUserStatuses({});
      setVoiceOccupancy({});
      return;
    }

    const savedStatus = localStorage.getItem('connectcord_status') || 'online';
    const socket = io(API_BASE, {
      auth: { token: token(), status: savedStatus },
      reconnection: true,
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    socket.on('connect', () => setRealtimeStatus('connected'));
    socket.on('disconnect', () => setRealtimeStatus('disconnected'));
    socket.on('connect_error', (error) => {
      setRealtimeStatus('disconnected');
      console.warn('ConnectCord real-time connection:', error.message);
    });

    socket.on('presence:sync', (payload) => {
      const next = {};
      for (const entry of (payload?.users || [])) {
        if (entry?.userId && entry.status && entry.status !== 'offline') {
          next[String(entry.userId)] = entry.status;
        }
      }
      setUserStatuses(next);
    });

    socket.on('presence:changed', (event) => {
      if (!event?.userId) return;
      setUserStatuses(prev => {
        const next = { ...prev };
        if (event.status && event.status !== 'offline') {
          next[String(event.userId)] = event.status;
        } else {
          delete next[String(event.userId)];
        }
        return next;
      });
    });

    socket.on('voice:occupancy', ({ channelId, participants }) => {
      if (!channelId) return;
      setVoiceOccupancy(prev => {
        const next = { ...prev };
        if (participants && participants.length > 0) {
          next[String(channelId)] = participants;
        } else {
          delete next[String(channelId)];
        }
        return next;
      });
    });

    return () => {
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
      setRealtimeStatus('disconnected');
    };
  }, [user]);

  // Watch active workspace for live voice room occupancy
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !user || !activeWorkspace?._id || realtimeStatus !== 'connected') return;
    socket.emit('workspace:watch', activeWorkspace._id, (res) => {
      if (res?.ok && res.occupancy) {
        setVoiceOccupancy(res.occupancy);
      }
    });
  }, [activeWorkspace?._id, user, realtimeStatus]);

  // Authenticated Server-Sent Events (SSE) stream
  useEffect(() => {
    if (!user || !token()) { setSseStatus('disconnected'); return; }
    const controller = new AbortController();
    let retryDelay = 1000;
    let disposed = false;

    const readStream = async () => {
      while (!disposed) {
        try {
          const response = await fetch(`${API_BASE}/api/events/stream`, {
            headers: { Authorization: `Bearer ${token()}`, Accept: 'text/event-stream' },
            signal: controller.signal,
          });
          if (!response.ok || !response.body) throw new Error(`SSE connection failed (${response.status})`);
          setSseStatus('connected');
          retryDelay = 1000;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!disposed) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split(/\r?\n\r?\n/);
            buffer = frames.pop() || '';
            for (const frame of frames) {
              const eventLine = frame.split(/\r?\n/).find(line => line.startsWith('event:'));
              const dataLine = frame.split(/\r?\n/).find(line => line.startsWith('data:'));
              if (!eventLine || !dataLine) continue;
              const eventName = eventLine.slice(6).trim();
              if (eventName === 'notification') {
                try {
                  const item = JSON.parse(dataLine.slice(5).trim());
                  setNotifications(prev => [item, ...prev].slice(0, 30));
                  setUnreadNotifications(prev => prev + 1);

                  const isViewingTargetChannel =
                    item.channelId && String(currentChannelRef.current?._id) === String(item.channelId);

                  if (item.channelId && !isViewingTargetChannel && ['new_message', 'mention', 'dm_message'].includes(item.type)) {
                    setUnreadByChannel(prev => ({
                      ...prev,
                      [String(item.channelId)]: (prev[String(item.channelId)] || 0) + 1,
                    }));
                  }

                  if (!isViewingTargetChannel) {
                    notify(`${item.title}: ${item.message}`);
                    sounds.playMessagePing();
                  }

                  if (
                    localStorage.getItem('connectcord_desktop_alerts') === 'true' &&
                    typeof Notification !== 'undefined' &&
                    Notification.permission === 'granted' &&
                    document.hidden
                  ) {
                    try {
                      new Notification(item.title || 'ConnectCord', { body: item.message || '' });
                    } catch {
                      // Ignore notification constructor issues
                    }
                  }

                  if (item.type === 'dm_message') {
                    refreshDMs();
                  } else if ((item.type === 'workspace_deleted' || item.type === 'member_kicked') && item.workspaceId) {
                    setWorkspaces(prev => {
                      const next = prev.filter(w => String(w._id) !== String(item.workspaceId));
                      if (String(activeWorkspaceRef.current?._id) === String(item.workspaceId)) {
                        const nextWs = next[0] || null;
                        setActiveWorkspace(nextWs);
                        setActiveChannel(nextWs ? 'general' : null);
                        setCallMode(null);
                      }
                      return next;
                    });
                  } else if (item.type === 'channel_deleted' && item.workspaceId) {
                    if (String(activeWorkspaceRef.current?._id) === String(item.workspaceId)) {
                      setChannelItems(prev => {
                        const next = prev.filter(c => String(c._id) !== String(item.channelId));
                        setActiveChannel(curr => (next.some(c => c.name === curr) ? curr : (next[0]?.name || null)));
                        return next;
                      });
                    }
                  } else if (
                    ['channel_created', 'member_joined', 'member_left', 'workspace_updated', 'role_updated'].includes(item.type) &&
                    item.workspaceId
                  ) {
                    refreshActiveWorkspace(item.workspaceId);
                  }
                } catch (error) {
                  console.warn('Could not parse SSE notification:', error);
                }
              }
            }
          }
        } catch (error) {
          if (error.name === 'AbortError' || disposed) break;
          console.warn('ConnectCord SSE stream:', error.message);
        }
        if (!disposed) {
          setSseStatus('disconnected');
          await new Promise(resolve => setTimeout(resolve, retryDelay));
          retryDelay = Math.min(retryDelay * 2, 15000);
        }
      }
    };

    readStream();
    return () => { disposed = true; controller.abort(); setSseStatus('disconnected'); };
  }, [user]);

  // Join selected channel room and listen for real-time message mutations
  useEffect(() => {
    const channel = currentChannel;
    const socket = socketRef.current;
    if (!channel || !socket || !user) return;

    const joinChannel = () => {
      socket.emit('channel:join', channel._id, (result) => {
        if (!result?.ok) notify(result?.message || 'Could not join real-time channel.');
      });
    };

    const onNewMessage = (m) => {
      if (String(m.channel) !== String(channel._id)) return;
      if (String(m.author?._id) !== String(user?.id)) {
        sounds.playMessagePing();
      }
      setMessages(prev => {
        if (prev.some(existing => String(existing.id) === String(m._id))) return prev;
        return [...prev, formatMessageItem(m)];
      });
      if (viewMode === 'dms') refreshDMs();
    };

    const onMessageUpdated = (m) => {
      if (String(m.channel) !== String(channel._id)) return;
      const formatted = formatMessageItem(m);
      setMessages(prev => prev.map(msg => (String(msg.id) === String(m._id) ? formatted : msg)));
      setPinnedMessages(prev => prev.map(msg => (String(msg.id) === String(m._id) ? formatted : msg)));
    };

    const onMessageDeleted = ({ messageId, channelId }) => {
      if (String(channelId) !== String(channel._id)) return;
      setMessages(prev => prev.filter(msg => String(msg.id) !== String(messageId)));
      setPinnedMessages(prev => prev.filter(msg => String(msg.id) !== String(messageId)));
      setReplyingTo(prev => (prev && String(prev.id) === String(messageId) ? null : prev));
    };

    const onMessagePinned = ({ messageId, channelId, pinned, message: updatedMsg }) => {
      if (String(channelId) !== String(channel._id)) return;
      setMessages(prev =>
        prev.map(msg => (String(msg.id) === String(messageId) ? { ...msg, pinned } : msg))
      );
      if (pinned && updatedMsg) {
        const formatted = formatMessageItem(updatedMsg);
        setPinnedMessages(prev =>
          prev.some(p => String(p.id) === String(messageId)) ? prev : [formatted, ...prev]
        );
      } else {
        setPinnedMessages(prev => prev.filter(p => String(p.id) !== String(messageId)));
      }
    };

    const onMessageReaction = (data) => {
      if (String(data.channelId) !== String(channel._id)) return;
      setMessages(prev =>
        prev.map(msg =>
          String(msg.id) === String(data.messageId)
            ? { ...msg, reactions: data.reactions || [] }
            : msg
        )
      );
    };

    const onTypingChanged = (event) => {
      if (String(event.userId) === String(user?.id)) return;
      setTypingUsers(prev => {
        const withoutUser = prev.filter(person => String(person.userId) !== String(event.userId));
        return event.isTyping ? [...withoutUser, { userId: event.userId, username: event.username || 'Someone' }] : withoutUser;
      });
    };

    if (socket.connected) joinChannel();
    socket.on('connect', joinChannel);
    socket.on('message:new', onNewMessage);
    socket.on('message:updated', onMessageUpdated);
    socket.on('message:deleted', onMessageDeleted);
    socket.on('message:pinned', onMessagePinned);
    socket.on('message:reaction', onMessageReaction);
    socket.on('typing:changed', onTypingChanged);

    return () => {
      socket.off('connect', joinChannel);
      socket.off('message:new', onNewMessage);
      socket.off('message:updated', onMessageUpdated);
      socket.off('message:deleted', onMessageDeleted);
      socket.off('message:pinned', onMessagePinned);
      socket.off('message:reaction', onMessageReaction);
      socket.off('typing:changed', onTypingChanged);
      socket.emit('typing:stop', channel._id);
      socket.emit('channel:leave', channel._id);
      setTypingUsers([]);
    };
  }, [currentChannel?._id, user, realtimeStatus]);

  // Load workspaces on sign in
  useEffect(() => {
    if (!user || !token()) {
      setWorkspaces([]);
      setActiveWorkspace(null);
      setChannelItems([]);
      setMessages([]);
      return;
    }
    api('/api/workspaces')
      .then(data => {
        setWorkspaces(data.workspaces || []);
        const chosen = data.workspaces?.[0];
        if (chosen) setActiveWorkspace(chosen);
        else {
          setActiveWorkspace(null);
          setChannelItems([]);
          setMessages([]);
        }
      })
      .catch(err => notify(err.message));
  }, [user?.id]);

  // Load workspace channels, members, and role
  useEffect(() => {
    if (!activeWorkspace?._id || !token()) {
      if (!activeWorkspace) {
        setChannelItems([]);
        setWorkspaceMembers([]);
        setMyWorkspaceRole('member');
      }
      return;
    }
    if (viewMode !== 'workspace') return;
    api(`/api/workspaces/${activeWorkspace._id}`)
      .then(data => {
        setChannelItems(data.channels || []);
        if (data.workspace?.members) setWorkspaceMembers(data.workspace.members);
        if (data.myRole) setMyWorkspaceRole(data.myRole);
        const defaultChannel =
          data.channels?.find(c => c.name === activeChannel) ||
          data.channels?.find(c => c.type !== 'voice') ||
          data.channels?.[0];
        if (defaultChannel && defaultChannel.name !== activeChannel) {
          setActiveChannel(defaultChannel.name);
        }
      })
      .catch(err => notify(err.message));
  }, [activeWorkspace?._id, viewMode]);

  // Fetch messages & pinned messages whenever currentChannel changes
  useEffect(() => {
    const channel = currentChannel;
    setReplyingTo(null);
    setEditingMessageId(null);
    setChannelSearch('');
    setShowChannelSearch(false);

    if (!channel || !token()) {
      setMessages([]);
      setPinnedMessages([]);
      setHasMoreMessages(false);
      return;
    }
    setLoadingMessages(true);
    api(`/api/messages/channels/${channel._id}?limit=40`)
      .then(data => {
        setMessages((data.messages || []).map(formatMessageItem));
        setHasMoreMessages(Boolean(data.hasMore));
      })
      .catch(err => notify(err.message))
      .finally(() => setLoadingMessages(false));

    api(`/api/messages/channels/${channel._id}/pins`)
      .then(data => setPinnedMessages((data.pins || []).map(formatMessageItem)))
      .catch(() => setPinnedMessages([]));
  }, [currentChannel?._id, user?.id]);

  const loadOlderMessages = async () => {
    const channel = currentChannel;
    const oldest = messages[0];
    if (!channel || !oldest?.createdAt || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const data = await api(
        `/api/messages/channels/${channel._id}?limit=40&before=${encodeURIComponent(oldest.createdAt)}`
      );
      const older = (data.messages || []).map(formatMessageItem);
      setMessages(prev => {
        const existingIds = new Set(prev.map(m => String(m.id)));
        const uniqueOlder = older.filter(m => !existingIds.has(String(m.id)));
        return [...uniqueOlder, ...prev];
      });
      setHasMoreMessages(Boolean(data.hasMore));
    } catch (err) {
      notify(err.message);
    } finally {
      setLoadingOlder(false);
    }
  };

  const reactToMessage = async (messageId, emoji) => {
    if (!user || !token()) {
      notify('Sign in to react to messages.');
      return;
    }
    try {
      await api(`/api/messages/${messageId}/reactions`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
    } catch (err) {
      notify(err.message);
    }
  };

  const startEditingMessage = (msg) => {
    setEditingMessageId(msg.id);
    setEditingText(msg.text || '');
  };

  const saveEditedMessage = async (messageId) => {
    const trimmed = editingText.trim();
    const targetMsg = messages.find(m => String(m.id) === String(messageId));
    if (!trimmed && (!targetMsg?.attachments || targetMsg.attachments.length === 0)) {
      notify('Message cannot be empty.');
      return;
    }
    try {
      await api(`/api/messages/${messageId}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: trimmed }),
      });
      setEditingMessageId(null);
      setEditingText('');
    } catch (err) {
      notify(err.message);
    }
  };

  const handleDeleteMessage = async (messageId) => {
    if (!window.confirm('Delete this message permanently?')) return;
    try {
      await api(`/api/messages/${messageId}`, { method: 'DELETE' });
      notify('Message deleted.');
    } catch (err) {
      notify(err.message);
    }
  };

  const handleTogglePin = async (messageId) => {
    try {
      const data = await api(`/api/messages/${messageId}/pin`, { method: 'POST' });
      notify(data.pinned ? 'Message pinned to channel' : 'Message unpinned');
    } catch (err) {
      notify(err.message);
    }
  };

  const stageAttachmentFile = (file) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      notify('Attachment exceeds 20MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPendingAttachment({
        file,
        dataUrl: reader.result,
        filename: file.name || `upload-${Date.now()}.png`,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) stageAttachmentFile(file);
    e.target.value = '';
  };

  const handleComposerPaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          stageAttachmentFile(file);
          return;
        }
      }
    }
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    const channel = currentChannel;
    if (!user || !channel) {
      notify(viewMode === 'dms' ? 'Select a user to send a direct message.' : 'Sign in and select a channel to send messages.');
      return;
    }
    if (!message.trim() && !pendingAttachment) return;

    const content = message.trim();
    const attachmentToUpload = pendingAttachment;
    const replyTarget = replyingTo;

    setMessage('');
    if (composerRef.current) composerRef.current.style.height = 'auto';
    setPendingAttachment(null);
    setReplyingTo(null);
    setShowEmojiPicker(false);
    socketRef.current?.emit('typing:stop', channel._id);

    try {
      let attachments = [];
      if (attachmentToUpload) {
        const uploadRes = await api('/api/messages/upload', {
          method: 'POST',
          body: JSON.stringify({
            filename: attachmentToUpload.filename,
            contentType: attachmentToUpload.contentType,
            data: attachmentToUpload.dataUrl,
          }),
        });
        attachments = [{
          url: uploadRes.url,
          filename: uploadRes.filename,
          contentType: uploadRes.contentType,
          size: uploadRes.size,
        }];
      }

      const data = await api(`/api/messages/channels/${channel._id}`, {
        method: 'POST',
        body: JSON.stringify({
          content,
          attachments,
          ...(replyTarget ? { replyTo: replyTarget.id } : {}),
        }),
      });
      if (!data.message) throw new Error('Message was saved but the server returned no message.');
      if (viewMode === 'dms') refreshDMs();
    } catch (err) {
      setMessage(content);
      setPendingAttachment(attachmentToUpload);
      setReplyingTo(replyTarget);
      notify(err.message);
    }
  };

  const createWorkspace = () => {
    if (!user) { setAuthMode('login'); return; }
    setActionForm({ name: '', description: '', inviteCode: '', type: 'text' });
    setActionModal('create-workspace');
  };

  const openEditWorkspace = () => {
    if (!user || !activeWorkspace) return;
    setActionForm({
      name: activeWorkspace.name || '',
      description: activeWorkspace.description || '',
      inviteCode: '',
      type: 'text',
    });
    setActionModal('edit-workspace');
  };

  const joinWorkspace = () => {
    if (!user) { setAuthMode('login'); return; }
    setActionForm({ name: '', description: '', inviteCode: '', type: 'text' });
    setActionModal('join-workspace');
  };

  const shareWorkspace = () => {
    if (!activeWorkspace) { notify('Select a workspace first.'); return; }
    setShowNewChat(true);
  };

  const createChannel = (defaultType = 'text') => {
    if (!user) { setAuthMode('login'); return; }
    if (!activeWorkspace) { notify('Create a workspace first.'); return; }
    if (!canManageChannels) { notify('Only workspace owners and admins can create channels.'); return; }
    setActionForm({ name: '', description: '', inviteCode: '', type: defaultType === 'voice' ? 'voice' : 'text' });
    setActionModal('create-channel');
  };

  const submitActionModal = async (e) => {
    e.preventDefault();
    setActionBusy(true);
    try {
      if (actionModal === 'create-workspace') {
        const name = actionForm.name.trim();
        if (!name) return;
        const data = await api('/api/workspaces', {
          method: 'POST',
          body: JSON.stringify({ name, description: actionForm.description.trim() }),
        });
        const workspace = data.workspace;
        setWorkspaces(prev => [workspace, ...prev]);
        setActiveWorkspace(workspace);
        setActiveChannel('general');
        setViewMode('workspace');
        setActionModal(null);
        notify('Workspace created with #general and 🔊 voice-lounge!');
      } else if (actionModal === 'edit-workspace') {
        if (!activeWorkspace) return;
        const name = actionForm.name.trim();
        if (!name) return;
        const data = await api(`/api/workspaces/${activeWorkspace._id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, description: actionForm.description.trim() }),
        });
        const updated = { ...activeWorkspace, ...data.workspace };
        setActiveWorkspace(updated);
        setWorkspaces(prev => prev.map(w => (String(w._id) === String(updated._id) ? updated : w)));
        setActionModal(null);
        notify('Workspace settings saved!');
      } else if (actionModal === 'join-workspace') {
        const inviteCode = actionForm.inviteCode.trim().toUpperCase();
        if (!inviteCode) return;
        const data = await api('/api/workspaces/join', {
          method: 'POST',
          body: JSON.stringify({ inviteCode }),
        });
        const workspace = data.workspace;
        setWorkspaces(prev => prev.some(item => String(item._id) === String(workspace._id))
          ? prev : [workspace, ...prev]);
        setActiveWorkspace(workspace);
        setActiveChannel('general');
        setViewMode('workspace');
        setActionModal(null);
        notify(data.alreadyMember ? 'You already belong to this workspace.' : `Joined ${workspace.name}!`);
      } else if (actionModal === 'create-channel') {
        const name = actionForm.name.trim();
        if (!name || !activeWorkspace) return;
        const data = await api(`/api/workspaces/${activeWorkspace._id}/channels`, {
          method: 'POST',
          body: JSON.stringify({
            name,
            description: actionForm.description.trim(),
            type: actionForm.type === 'voice' ? 'voice' : 'text',
          }),
        });
        setChannelItems(prev => [...prev, data.channel]);
        setActiveChannel(data.channel.name);
        setCallMode(data.channel.type === 'voice' ? 'voice' : null);
        setActionModal(null);
        notify(`${data.channel.type === 'voice' ? '🔊 ' : '#'}${data.channel.name} created!`);
      }
    } catch (err) {
      notify(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRotateInviteCode = async () => {
    if (!activeWorkspace || !canManageWorkspace) return;
    try {
      const data = await api(`/api/workspaces/${activeWorkspace._id}/invite-code`, { method: 'POST' });
      const updated = { ...activeWorkspace, inviteCode: data.inviteCode };
      setActiveWorkspace(updated);
      setWorkspaces(prev => prev.map(w => (String(w._id) === String(updated._id) ? updated : w)));
      notify('Generated a fresh workspace invite code!');
    } catch (err) {
      notify(err.message);
    }
  };

  const handleChangeMemberRole = async (memberId, nextRole) => {
    if (!activeWorkspace) return;
    try {
      const data = await api(`/api/workspaces/${activeWorkspace._id}/members/${memberId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      setActiveWorkspace(prev => (prev ? { ...prev, memberRoles: data.memberRoles } : prev));
      notify(`Updated role to ${nextRole.toUpperCase()}`);
    } catch (err) {
      notify(err.message);
    }
  };

  const handleKickMember = async (memberId, username) => {
    if (!activeWorkspace) return;
    if (!window.confirm(`Remove ${username} from "${activeWorkspace.name}"?`)) return;
    try {
      await api(`/api/workspaces/${activeWorkspace._id}/members/${memberId}`, { method: 'DELETE' });
      setWorkspaceMembers(prev => prev.filter(m => String(m._id) !== String(memberId)));
      notify(`Removed ${username} from workspace.`);
    } catch (err) {
      notify(err.message);
    }
  };

  const handleLeaveWorkspace = async () => {
    if (!activeWorkspace) return;
    if (!window.confirm(`Leave "${activeWorkspace.name}"? You will need an invite code to rejoin.`)) return;
    const leavingId = activeWorkspace._id;
    try {
      await api(`/api/workspaces/${leavingId}/leave`, { method: 'POST' });
      notify(`Left "${activeWorkspace.name}".`);
      setWorkspaces(prev => {
        const next = prev.filter(w => String(w._id) !== String(leavingId));
        const nextWs = next[0] || null;
        setActiveWorkspace(nextWs);
        setActiveChannel(nextWs ? 'general' : null);
        setCallMode(null);
        return next;
      });
    } catch (err) {
      notify(err.message);
    }
  };

  const deleteChannelById = async (channelObj) => {
    if (!user || !activeWorkspace || !channelObj) return;
    if (!canManageChannels) {
      notify('Only workspace owners and admins can delete channels.');
      return;
    }
    if (channelObj.type !== 'voice' && totalTextChannelsCount <= 1) {
      notify('A workspace must keep at least one text channel.');
      return;
    }
    const prefix = channelObj.type === 'voice' ? '🔊 ' : '#';
    if (!window.confirm(`Are you sure you want to delete ${prefix}${channelObj.name}?\n\nAll messages in this channel will be permanently removed.`)) {
      return;
    }
    try {
      await api(`/api/workspaces/${activeWorkspace._id}/channels/${channelObj._id}`, { method: 'DELETE' });
      notify(`Channel ${prefix}${channelObj.name} deleted.`);
      sounds.playMessagePing();
      setChannelItems(prev => {
        const next = prev.filter(c => String(c._id) !== String(channelObj._id));
        if (activeChannel === channelObj.name) {
          const fallback = next.find(c => c.type !== 'voice') || next[0];
          setActiveChannel(fallback?.name || null);
          setCallMode(null);
        }
        return next;
      });
    } catch (err) {
      notify(err.message || 'Could not delete channel');
    }
  };

  const deleteWorkspaceById = async (workspaceId, workspaceName) => {
    if (!user) return;
    const ws = workspaces.find(w => String(w._id) === String(workspaceId)) || activeWorkspace;
    const isOwner = String(ws?.owner?._id || ws?.owner) === String(user.id);
    if (!isOwner) {
      notify('Only the workspace owner can delete this workspace.');
      return;
    }
    if (!window.confirm(`Are you sure you want to permanently delete "${workspaceName || 'this workspace'}"?\n\nThis will delete all channels, messages, and attachments in it. This action cannot be undone.`)) {
      return;
    }
    try {
      await api(`/api/workspaces/${workspaceId}`, { method: 'DELETE' });
      notify(`Workspace "${workspaceName}" deleted.`);
      sounds.playLeaveSound();
      setWorkspaces(prev => {
        const next = prev.filter(w => String(w._id) !== String(workspaceId));
        if (String(activeWorkspace?._id) === String(workspaceId)) {
          const nextWs = next[0] || null;
          setActiveWorkspace(nextWs);
          setActiveChannel(nextWs ? 'general' : null);
          setCallMode(null);
          if (!nextWs) {
            setChannelItems([]);
            setWorkspaceMembers([]);
            setMessages([]);
          }
        }
        return next;
      });
    } catch (err) {
      notify(err.message || 'Could not delete workspace');
    }
  };

  const openAccountSettings = () => {
    if (!user) { setAuthMode('login'); return; }
    setProfileForm({ username: user.username || '', bio: user.bio || '' });
    setShowAccountModal(true);
  };

  const saveProfileSettings = async (e) => {
    e.preventDefault();
    setProfileBusy(true);
    try {
      const data = await api('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          username: profileForm.username.trim(),
          bio: profileForm.bio.trim(),
        }),
      });
      localStorage.setItem('connectcord_user', JSON.stringify(data.user));
      setUser(data.user);
      if (activeWorkspace?._id) refreshActiveWorkspace(activeWorkspace._id);
      notify('Profile updated!');
    } catch (err) {
      notify(err.message);
    } finally {
      setProfileBusy(false);
    }
  };

  const handleNotificationClick = (item) => {
    setShowNotifications(false);
    if (item.type === 'dm_message' && item.senderId) {
      const target = registeredUsers.find(u => String(u.id) === String(item.senderId)) || {
        id: item.senderId,
        username: item.senderUsername || 'User',
      };
      setViewMode('dms');
      setActiveDMUser(target);
      setCallMode(null);
    } else if (item.workspaceId) {
      const ws = workspaces.find(w => String(w._id) === String(item.workspaceId));
      if (ws) {
        setViewMode('workspace');
        setActiveWorkspace(ws);
        if (item.channelName) setActiveChannel(item.channelName);
        setCallMode(null);
      }
    }
  };

  const submitAuth = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const endpoint = authMode === 'register' ? 'register' : 'login';
      const payload = authMode === 'register' ? auth : { email: auth.email, password: auth.password };
      const response = await fetch(`${API_BASE}/api/auth/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Something went wrong.');
      if (data.token) localStorage.setItem('token', data.token);
      const safeUser = data.user || { username: auth.username || auth.email.split('@')[0], email: auth.email };
      localStorage.setItem('connectcord_user', JSON.stringify(safeUser));
      setUser(safeUser);
      setAuthMode('');
      notify(authMode === 'register' ? 'Account created — welcome to ConnectCord!' : 'You’re back. Welcome in!');
    } catch (err) {
      notify(err.message === 'Failed to fetch' ? `Could not reach backend at ${API_BASE}.` : err.message);
    } finally {
      setBusy(false);
    }
  };

  const isVoiceChannel = currentChannel?.type === 'voice';
  const chatTitle = viewMode === 'dms'
    ? (activeDMUser ? `@${activeDMUser.username}` : 'Direct Messages')
    : (activeChannel ? `${isVoiceChannel ? '🔊 ' : '#'}${activeChannel}` : (activeWorkspace?.name || 'ConnectCord'));

  const chatTag = viewMode === 'dms'
    ? 'DIRECT'
    : (isVoiceChannel ? 'VOICE & VIDEO' : (user && activeWorkspace ? activeWorkspace.name.toUpperCase() : 'WORKSPACE'));

  const targetDMStatus = viewMode === 'dms' && activeDMUser
    ? getUserStatus(activeDMUser.id)
    : 'offline';

  const renderChannelRow = (channelObj) => {
    const channelName = channelObj.name;
    const isVoice = channelObj.type === 'voice';
    const isSelected = activeChannel === channelName;
    const unread = unreadByChannel[String(channelObj._id)] || 0;
    const activeCallers = voiceOccupancy[String(channelObj._id)] || [];
    const canDeleteThis = canManageChannels && (isVoice || totalTextChannelsCount > 1);

    return (
      <div key={channelObj._id || channelName} className="channel-group-item">
        <div className={`channel-item-row ${isSelected ? 'active' : ''}`}>
          <button
            className={`channel-item ${isSelected ? 'active' : ''}`}
            onClick={() => {
              if (isVoice) {
                setActiveChannel(channelName);
                if (realtimeStatus === 'connected' && socketRef.current?.connected) {
                  setCallMode('voice');
                } else {
                  setCallMode(null);
                }
              } else {
                setActiveChannel(isSelected ? null : channelName);
                setCallMode(null);
              }
            }}
            title={isVoice ? `Join voice channel ${channelName}` : `#${channelName}`}
          >
            <Icon name={isVoice ? 'volume' : 'hash'} size={15} />
            <span>{channelName}</span>
            {activeCallers.length > 0 && (
              <span className="channel-live-count" title={`${activeCallers.length} in voice`}>
                {activeCallers.length}
              </span>
            )}
            {unread > 0 && !isSelected && (
              <span className="channel-unread-pill">{unread > 9 ? '9+' : unread}</span>
            )}
          </button>
          {canDeleteThis && (
            <button
              className="channel-delete-btn"
              onClick={(e) => {
                e.stopPropagation();
                deleteChannelById(channelObj);
              }}
              title={`Delete ${channelName}`}
              aria-label={`Delete ${channelName}`}
            >
              <Icon name="trash" size={13} />
            </button>
          )}
        </div>

        {activeCallers.length > 0 && (
          <div className="sidebar-voice-occupants">
            {activeCallers.map((caller) => (
              <div key={caller.peerId} className="sidebar-voice-user">
                <span className="sidebar-voice-avatar">
                  {(caller.username || '?').slice(0, 2).toUpperCase()}
                </span>
                <span className="sidebar-voice-name">{caller.username}</span>
                {caller.hasVideo && <span className="sidebar-voice-tag">{caller.isScreen ? '🖥' : '📹'}</span>}
                {caller.isMuted && <span className="sidebar-voice-tag">🔇</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <main
      className={`app-shell ${isDraggingSidebar || isDraggingDetails ? 'is-resizing' : ''} ${!showDetails ? 'details-hidden' : ''}`}
      style={{
        '--sidebar-width': `${sidebarWidth}px`,
        '--details-width': `${detailsWidth}px`,
      }}
    >
      {/* RAIL: Leftmost navigation */}
      <aside className="workspace-rail">
        <button
          className={`brand-mark ${viewMode === 'dms' ? 'selected' : ''}`}
          aria-label="Direct Messages"
          title="Direct Messages & Friends"
          onClick={() => {
            if (!user) { setAuthMode('login'); return; }
            setViewMode('dms');
            setCallMode(null);
          }}
        >
          <span className="brand-symbol"><i /><i /><i /></span>
        </button>

        <div className="rail-divider" />

        {user && workspaces.map((workspace, index) => (
          <button
            key={workspace._id}
            className={`rail-server ${viewMode === 'workspace' && String(activeWorkspace?._id) === String(workspace._id) ? 'selected' : ''}`}
            title={workspace.name}
            onClick={() => {
              setViewMode('workspace');
              setActiveWorkspace(workspace);
              setActiveChannel('general');
              setCallMode(null);
            }}
          >
            <span className={`server-monogram ${['', 'mint', 'violet'][index % 3]}`}>
              {workspace.name.slice(0, 2).toUpperCase()}
            </span>
            {viewMode === 'workspace' && String(activeWorkspace?._id) === String(workspace._id) && <span className="rail-indicator" />}
          </button>
        ))}

        <button className="rail-add" title="Create a workspace" onClick={createWorkspace}><Icon name="plus" size={21} /></button>
        <button className="rail-add" title="Join a workspace with an invite code" onClick={joinWorkspace}><Icon name="compass" size={20} /></button>

        <div className="rail-bottom">
          <div className="notification-rail-wrap" ref={notificationsRef}>
            <button
              className={`rail-add notification-rail-btn ${showNotifications ? 'pressed' : ''}`}
              title={`Notifications (${notifications.length})`}
              aria-label="Notifications"
              onClick={(e) => {
                e.stopPropagation();
                if (!user) { setAuthMode('login'); return; }
                const nextOpen = !showNotifications;
                closeAllPopovers();
                setShowNotifications(nextOpen);
                setUnreadNotifications(0);
              }}
            >
              <Icon name="bell" size={19} />
              {unreadNotifications > 0 && (
                <span className="notification-badge">{unreadNotifications > 9 ? '9+' : unreadNotifications}</span>
              )}
            </button>

            {showNotifications && user && (
              <div className="notifications-popover" onClick={e => e.stopPropagation()}>
                <div className="notifications-popover-head">
                  <span>NOTIFICATIONS</span>
                  <div className="notifications-head-actions">
                    <button
                      type="button"
                      className={`notif-pref-btn ${!muteChimes ? 'active' : ''}`}
                      onClick={toggleMuteChimes}
                      title={muteChimes ? 'Unmute sound chimes' : 'Mute sound chimes'}
                    >
                      {muteChimes ? '🔇 Muted' : '🔔 Chimes'}
                    </button>
                    <button
                      type="button"
                      className={`notif-pref-btn ${desktopAlerts ? 'active' : ''}`}
                      onClick={toggleDesktopAlerts}
                      title="Toggle browser desktop notifications"
                    >
                      {desktopAlerts ? '🖥 Alerts On' : '🖥 Alerts'}
                    </button>
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        className="notifications-clear-btn"
                        onClick={() => {
                          setNotifications([]);
                          setUnreadNotifications(0);
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="notifications-popover-list">
                  {notifications.length === 0 ? (
                    <p className="empty-state" style={{ margin: '12px 4px', textAlign: 'center' }}>
                      You’re all caught up!
                    </p>
                  ) : (
                    notifications.map((item, idx) => (
                      <div
                        key={`${item.createdAt || idx}-${idx}`}
                        className={`notification-item ${item.type === 'mention' ? 'is-mention' : ''} ${(item.workspaceId || item.senderId) ? 'is-clickable' : ''}`}
                        onClick={() => handleNotificationClick(item)}
                      >
                        <div className="notification-item-top">
                          <strong>{item.title || 'Activity'}</strong>
                          {item.createdAt && (
                            <time>{new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                          )}
                        </div>
                        <p>{item.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="avatar avatar-orange user-rail"
            onClick={openAccountSettings}
            title={user ? `${user.username} — Account details` : 'Sign in'}
            aria-label={user ? 'Account details' : 'Sign in'}
          >
            {user?.username?.slice(0, 2).toUpperCase() || 'CC'}
            <span className={`presence ${user ? (userCustomStatus === 'offline' ? '' : userCustomStatus) : ''}`} />
          </button>
        </div>
      </aside>

      {/* SIDEBAR */}
      <aside className="sidebar">
        <div className="sidebar-top">
          <div style={{ minWidth: 0 }}>
            <p className="eyebrow">
              {viewMode === 'dms' ? 'DIRECT MESSAGES' : `WORKSPACE${user && activeWorkspace ? ` · ${effectiveRole.toUpperCase()}` : ''}`}
            </p>
            <button
              className="workspace-title"
              title={viewMode === 'dms' ? 'Direct Messages' : (activeWorkspace ? `${activeWorkspace.name} — Invite & Settings` : 'Create a workspace')}
              onClick={() => {
                if (!user) { setAuthMode('login'); return; }
                if (viewMode === 'workspace') {
                  if (activeWorkspace) setShowNewChat(true);
                  else createWorkspace();
                } else {
                  setViewMode('workspace');
                }
              }}
            >
              {viewMode === 'dms' ? 'Direct Messages' : (activeWorkspace?.name || (user ? 'No workspace yet' : 'ConnectCord'))}
            </button>
          </div>
          <div style={{ display: 'flex', gap: '2px' }}>
            {viewMode === 'workspace' && user && activeWorkspace && canManageWorkspace && (
              <button
                className="icon-button subtle"
                onClick={openEditWorkspace}
                aria-label="Edit workspace settings"
                title="Workspace settings"
              >
                <Icon name="settings" size={16} />
              </button>
            )}
            <button
              className="icon-button subtle"
              onClick={() => (user ? setShowNewChat(true) : setAuthMode('login'))}
              aria-label={user && activeWorkspace ? 'Share workspace invite code' : 'Create workspace'}
              title={user && activeWorkspace ? 'Share workspace invite code' : 'Create or join a workspace'}
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>

        <div className="workspace-status">
          <span className={`status-pulse ${realtimeStatus === "connected" ? "is-live" : ""}`} />
          {!user ? "Signed out" : (realtimeStatus === "connected" ? "Live connection" : "Connecting…")}
          {user && (
            <span title={sseStatus === 'connected' ? 'SSE notifications connected' : 'SSE notifications reconnecting'} style={{ fontSize: 9, color: sseStatus === 'connected' ? '#3DF5A6' : '#7E90A8' }}>
              · SSE {sseStatus === 'connected' ? 'live' : 'offline'}
            </span>
          )}
          <span className="status-spark">✳</span>
        </div>

        <label className="searchbox">
          <Icon name="search" size={16} />
          <input
            ref={searchInputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={viewMode === 'dms' ? "Find people..." : "Search..."}
          />
          {query ? (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              title="Clear search"
            >
              ×
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </label>

        {viewMode === 'workspace' ? (
          <div className="sidebar-scroll-body">
            <div className="sidebar-section-head">
              <span>TEXT CHANNELS</span>
              {user && activeWorkspace && canManageChannels && (
                <button onClick={() => createChannel('text')} aria-label="Add text channel" title="Add text channel"><Icon name="plus" size={15} /></button>
              )}
            </div>
            <nav className="channel-list">
              {user && textChannels.map(renderChannelRow)}
              {!user && <p className="empty-state">Sign in to access your workspaces and channels.</p>}
              {user && !channelItems.length && <p className="empty-state">Create or join a workspace to see channels.</p>}
              {user && channelItems.length > 0 && textChannels.length === 0 && (
                <p className="empty-state">No text channels match "{query}".</p>
              )}
            </nav>

            {user && activeWorkspace && (voiceChannels.length > 0 || canManageChannels) && (
              <>
                <div className="sidebar-section-head" style={{ marginTop: '20px' }}>
                  <span>VOICE CHANNELS</span>
                  {canManageChannels && (
                    <button onClick={() => createChannel('voice')} aria-label="Add voice channel" title="Add voice channel"><Icon name="plus" size={15} /></button>
                  )}
                </div>
                <nav className="channel-list">
                  {voiceChannels.map(renderChannelRow)}
                  {voiceChannels.length === 0 && !query && (
                    <p className="empty-state">Click + to create a dedicated voice room.</p>
                  )}
                </nav>
              </>
            )}

            <div className="sidebar-section-head dm-heading">
              <span>DIRECT MESSAGES</span>
              {user && (
                <button onClick={() => setViewMode('dms')} aria-label="View all direct messages" title="View all direct messages"><Icon name="plus" size={15} /></button>
              )}
            </div>
            <div className="conversation-list">
              {user && sortedFilteredUsers.slice(0, 6).map(u => {
                const status = getUserStatus(u.id);
                const dmMeta = dmMetaByUserId[String(u.id)];
                const dmUnread = dmMeta ? (unreadByChannel[String(dmMeta.id)] || 0) : 0;
                const isSelected = viewMode === 'dms' && activeDMUser?.id === u.id;
                return (
                  <button
                    key={u.id}
                    className={`conversation ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      setViewMode('dms');
                      setActiveDMUser(u);
                      setCallMode(null);
                    }}
                  >
                    <span className="avatar orange">
                      {u.username.slice(0, 2).toUpperCase()}
                      <span className={`presence ${status === 'offline' ? '' : status}`} />
                    </span>
                    <span className="conversation-copy">
                      <span className="conversation-name">{u.username}</span>
                      <span className="conversation-preview">
                        {dmMeta?.preview && dmMeta.preview !== 'No messages yet' ? dmMeta.preview : (u.bio || getStatusLabel(status))}
                      </span>
                    </span>
                    {dmUnread > 0 && (
                      <span className="channel-unread-pill">{dmUnread > 9 ? '9+' : dmUnread}</span>
                    )}
                  </button>
                );
              })}
              {user && registeredUsers.length === 0 && (
                <p className="empty-state">No other registered users yet.</p>
              )}
              {user && registeredUsers.length > 0 && sortedFilteredUsers.length === 0 && (
                <p className="empty-state">No people match "{query}".</p>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="sidebar-section-head">
              <span>DIRECT CONVERSATIONS ({sortedFilteredUsers.length})</span>
            </div>
            <div className="conversation-list">
              {sortedFilteredUsers.map(u => {
                const status = getUserStatus(u.id);
                const dmMeta = dmMetaByUserId[String(u.id)];
                const dmUnread = dmMeta ? (unreadByChannel[String(dmMeta.id)] || 0) : 0;
                const isSelected = activeDMUser?.id === u.id;
                return (
                  <button
                    key={u.id}
                    className={`conversation ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      if (isSelected) {
                        setActiveDMUser(null);
                        setActiveDMChannel(null);
                      } else {
                        setActiveDMUser(u);
                      }
                      setCallMode(null);
                    }}
                  >
                    <span className="avatar orange">
                      {u.username.slice(0, 2).toUpperCase()}
                      <span className={`presence ${status === 'offline' ? '' : status}`} />
                    </span>
                    <span className="conversation-copy">
                      <span className="conversation-name">@{u.username}</span>
                      <span className="conversation-preview">
                        {dmMeta?.preview && dmMeta.preview !== 'No messages yet' ? dmMeta.preview : (u.bio || getStatusLabel(status))}
                      </span>
                    </span>
                    <span className="dm-meta-col">
                      {dmMeta?.time && <small>{dmMeta.time}</small>}
                      {dmUnread > 0 && !isSelected && (
                        <span className="channel-unread-pill">{dmUnread > 9 ? '9+' : dmUnread}</span>
                      )}
                    </span>
                  </button>
                );
              })}
              {registeredUsers.length === 0 && (
                <p className="empty-state">No other users found yet. Invite a friend to join ConnectCord!</p>
              )}
              {registeredUsers.length > 0 && sortedFilteredUsers.length === 0 && (
                <p className="empty-state">No people match "{query}".</p>
              )}
            </div>
          </>
        )}

        <div className="sidebar-footer">
          {/* Profile options popover */}
          {showProfileMenu && user && (
            <div className="profile-popover-menu" ref={profileMenuRef} onClick={e => e.stopPropagation()}>
              <div className="profile-popover-header">
                <div className="avatar avatar-orange popover-avatar">
                  {user.username?.slice(0, 2).toUpperCase() || 'CC'}
                  <span className={`presence ${userCustomStatus === 'offline' ? '' : userCustomStatus}`} />
                </div>
                <div className="popover-user-info">
                  <strong className="popover-username">{user.username}</strong>
                  <span className="popover-email">{user.bio || user.email || 'Registered Member'}</span>
                  <span className="popover-id">TAG: #{String(user.id || user._id || '0001').slice(-4).toUpperCase()}</span>
                </div>
              </div>

              <div className="popover-divider" />

              <div className="popover-section-label">ONLINE STATUS</div>
              <div className="popover-status-grid">
                <button
                  type="button"
                  className={`popover-status-btn ${userCustomStatus === 'online' ? 'active' : ''}`}
                  onClick={() => updateMyStatus('online', 'Online')}
                >
                  <span className="presence online" style={{ position: 'static' }} /> Online
                </button>
                <button
                  type="button"
                  className={`popover-status-btn ${userCustomStatus === 'idle' ? 'active' : ''}`}
                  onClick={() => updateMyStatus('idle', 'Idle')}
                >
                  <span className="presence idle" style={{ position: 'static' }} /> Idle
                </button>
                <button
                  type="button"
                  className={`popover-status-btn ${userCustomStatus === 'dnd' ? 'active' : ''}`}
                  onClick={() => updateMyStatus('dnd', 'Do Not Disturb')}
                >
                  <span className="presence dnd" style={{ position: 'static' }} /> DND
                </button>
                <button
                  type="button"
                  className={`popover-status-btn ${userCustomStatus === 'offline' ? 'active' : ''}`}
                  onClick={() => updateMyStatus('offline', 'Invisible')}
                >
                  <span className="presence" style={{ position: 'static' }} /> Invisible
                </button>
              </div>

              <div className="popover-divider" />

              <div className="popover-menu-items">
                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    navigator.clipboard?.writeText(user.username);
                    notify(`Copied username: ${user.username}`);
                    setShowProfileMenu(false);
                  }}
                >
                  <Icon name="user" size={15} />
                  <span>Copy Username</span>
                </button>

                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    setShowMicModal(true);
                    setShowProfileMenu(false);
                  }}
                >
                  <Icon name="phone" size={15} />
                  <span>Microphone & Audio Test</span>
                </button>

                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    sounds.playMessagePing();
                    notify(muteChimes ? 'Unmute chimes in Notifications to hear test ping' : 'Testing ConnectCord chime ping');
                  }}
                >
                  <Icon name="bell" size={15} />
                  <span>Test Audio Chime</span>
                </button>

                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    setShowProfileMenu(false);
                    openAccountSettings();
                  }}
                >
                  <Icon name="settings" size={15} />
                  <span>Edit Profile & Account</span>
                </button>

                <div className="popover-divider" />

                <button
                  type="button"
                  className="popover-item danger-item"
                  onClick={handleLogout}
                >
                  <Icon name="leave" size={15} />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}

          <div className="profile-card">
            <div className="avatar avatar-orange" onClick={openAccountSettings} style={{ cursor: 'pointer' }}>
              {user?.username?.slice(0, 2).toUpperCase() || 'CC'}
              <span className={`presence ${user ? (userCustomStatus === 'offline' ? '' : userCustomStatus) : ''}`} />
            </div>
            <div className="profile-copy">
              <strong>{user?.username || 'Guest'}</strong>
              <span>
                <i className={user ? `tiny-${userCustomStatus}` : 'tiny-offline'} />
                {!user
                  ? 'Not signed in'
                  : userCustomStatus === 'idle'
                  ? 'Away'
                  : userCustomStatus === 'dnd'
                  ? 'Do Not Disturb'
                  : userCustomStatus === 'offline'
                  ? 'Invisible'
                  : (realtimeStatus === 'connected' ? 'Connected' : 'Connecting…')}
              </span>
            </div>
            <button
              className={`icon-button subtle ${showProfileMenu ? 'pressed' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                if (!user) {
                  setAuthMode('login');
                } else {
                  const next = !showProfileMenu;
                  closeAllPopovers();
                  setShowProfileMenu(next);
                }
              }}
              title={user ? 'Profile options' : 'Sign in'}
              aria-label="Profile options"
            >
              <Icon name="more" />
            </button>
          </div>
        </div>
      </aside>

      {/* SIDEBAR RESIZER */}
      <div
        className={`sidebar-resizer ${isDraggingSidebar ? 'active' : ''}`}
        onMouseDown={startSidebarResize}
        title="Drag to resize sidebar"
      />

      {/* CHAT PANEL */}
      {!user || !currentChannel ? (
        <section className="chat-panel chat-empty-brand-panel">
          <div className="brand-landing-wrapper">
            <div className="brand-landing-card">
              <div className="brand-landing-badge">
                <span className="brand-symbol large"><i /><i /><i /></span>
              </div>
              <h1 className="brand-landing-title">ConnectCord</h1>
              <p className="brand-landing-tagline">
                Where real-time conversations, crystal-clear voice, video, and screen sharing come alive.
              </p>
              <div className="brand-landing-divider" />
              {!user ? (
                <>
                  <p className="brand-landing-instruction">
                    Sign in or create an account to create workspaces, send real-time messages, and start voice or video calls.
                  </p>
                  <div className="brand-landing-buttons">
                    <button className="primary-pill-btn" onClick={() => setAuthMode('login')}>
                      Sign In
                    </button>
                    <button className="secondary-pill-btn" onClick={() => setAuthMode('register')}>
                      <Icon name="plus" size={15} /> Create Account
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="brand-landing-instruction">
                    {viewMode === 'dms'
                      ? 'Pick a person from the registered members on the left to start a direct message.'
                      : (activeWorkspace
                          ? `Select a text or voice channel from "${activeWorkspace.name}" to start collaborating.`
                          : 'Create a new workspace or join one with an invite code to start connecting.')}
                  </p>
                  <div className="brand-landing-buttons">
                    {viewMode === 'workspace' && activeWorkspace && canManageChannels && (
                      <button className="primary-pill-btn" onClick={() => createChannel('text')}>
                        <Icon name="plus" size={15} /> Create Channel
                      </button>
                    )}
                    {viewMode === 'workspace' && (
                      <button className="secondary-pill-btn" onClick={createWorkspace}>
                        <Icon name="plus" size={15} /> New Workspace
                      </button>
                    )}
                    {viewMode === 'workspace' && !activeWorkspace && (
                      <button className="secondary-pill-btn" onClick={joinWorkspace}>
                        <Icon name="compass" size={15} /> Join with Code
                      </button>
                    )}
                    <button
                      className="secondary-pill-btn"
                      onClick={() => setViewMode(viewMode === 'workspace' ? 'dms' : 'workspace')}
                    >
                      <Icon name="sparkle" size={15} /> {viewMode === 'workspace' ? 'Go to Direct Messages' : 'Go to Workspaces'}
                    </button>
                    {viewMode === 'workspace' && activeWorkspace && (
                      <button className="secondary-pill-btn" onClick={shareWorkspace}>
                        <Icon name="more" size={15} /> Share Invite Code
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section
          className={`chat-panel ${isDraggingFile ? 'is-drop-target' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDraggingFile) setIsDraggingFile(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setIsDraggingFile(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            const dropped = e.dataTransfer?.files?.[0];
            if (dropped) stageAttachmentFile(dropped);
          }}
        >
          {isDraggingFile && (
            <div className="file-drop-overlay">
              <div className="file-drop-card">
                <Icon name="paperclip" size={28} />
                <strong>Drop file to attach</strong>
                <span>Images, video, audio, PDF, TXT, CSV, JSON, ZIP up to 20MB</span>
              </div>
            </div>
          )}

          <header className="chat-header">
            <div className="chat-heading">
              <span className={`avatar ${viewMode === 'dms' ? 'peach' : 'orange'}`}>
                {viewMode === 'dms'
                  ? (activeDMUser?.username?.slice(0, 2).toUpperCase() || '@')
                  : (isVoiceChannel ? <Icon name="volume" size={18} /> : '#')}
              </span>
              <div>
                <div className="chat-title-row">
                  <h1>{chatTitle}</h1>
                  <span className="private-tag">{chatTag}</span>
                </div>
                <p>
                  {viewMode === 'dms' ? (
                    <>
                      <i className={`tiny-${targetDMStatus}`} /> {getStatusLabel(targetDMStatus)}
                      {activeDMUser?.bio ? ` · ${activeDMUser.bio}` : ''}
                    </>
                  ) : currentChannel?.description ? (
                    currentChannel.description
                  ) : (
                    realtimeStatus === 'connected' ? <><i className="tiny-online" /> Real-time channel active</> : 'Connecting…'
                  )}
                </p>
              </div>
            </div>

            <div className="header-actions">
              {showChannelSearch && (
                <div className="header-search-pill">
                  <Icon name="search" size={14} />
                  <input
                    autoFocus
                    value={channelSearch}
                    onChange={e => setChannelSearch(e.target.value)}
                    placeholder="Find in chat..."
                  />
                  {channelSearch && (
                    <button type="button" onClick={() => setChannelSearch('')}>×</button>
                  )}
                </div>
              )}

              <button
                className={`icon-button ${showChannelSearch ? 'pressed' : ''}`}
                onClick={() => {
                  setShowChannelSearch(v => {
                    if (v) setChannelSearch('');
                    return !v;
                  });
                }}
                title="Search messages in channel"
                aria-label="Search messages in channel"
              >
                <Icon name="search" size={17} />
              </button>

              <div className="header-menu-wrap" ref={pinsPopoverRef}>
                <button
                  className={`icon-button ${showPinsPopover ? 'pressed' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !showPinsPopover;
                    closeAllPopovers();
                    setShowPinsPopover(next);
                  }}
                  title={`Pinned messages (${pinnedMessages.length})`}
                  aria-label="Pinned messages"
                >
                  <Icon name="pin" size={17} />
                  {pinnedMessages.length > 0 && (
                    <span className="header-pin-dot">{pinnedMessages.length}</span>
                  )}
                </button>

                {showPinsPopover && (
                  <div className="pins-popover-menu" onClick={e => e.stopPropagation()}>
                    <div className="notifications-popover-head">
                      <span>PINNED MESSAGES ({pinnedMessages.length})</span>
                    </div>
                    <div className="notifications-popover-list">
                      {pinnedMessages.length === 0 ? (
                        <p className="empty-state" style={{ textAlign: 'center', margin: '12px 4px' }}>
                          No pinned messages in this conversation yet.
                        </p>
                      ) : (
                        pinnedMessages.map((pm) => (
                          <div key={pm.id} className="notification-item">
                            <div className="notification-item-top">
                              <strong>{pm.author}</strong>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <time>{pm.time}</time>
                                {(viewMode === 'dms' || canModerate) && (
                                  <button
                                    type="button"
                                    className="notifications-clear-btn"
                                    onClick={() => handleTogglePin(pm.id)}
                                  >
                                    Unpin
                                  </button>
                                )}
                              </div>
                            </div>
                            <p>{pm.text || (pm.attachments?.length ? '📎 Attachment' : '')}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                className={`icon-button ${callMode === "voice" ? "call-active" : ""}`}
                onClick={() => {
                  if (!user) { notify("Sign in to make a voice call."); return; }
                  if (realtimeStatus !== "connected" || !socketRef.current?.connected) {
                    notify("Wait for the real-time connection to reconnect.");
                    return;
                  }
                  if (!currentChannel) {
                    notify("Select a conversation before starting a voice call.");
                    return;
                  }
                  setCallMode((prev) => (prev === "voice" ? null : "voice"));
                }}
                title={callMode === "voice" ? "End voice call" : "Start voice call directly"}
                aria-label="Start voice call"
              >
                <Icon name="phone" />
              </button>

              <button
                className={`icon-button ${callMode === "video" ? "call-active" : ""}`}
                onClick={() => {
                  if (!user) { notify("Sign in to make a video call."); return; }
                  if (realtimeStatus !== "connected" || !socketRef.current?.connected) {
                    notify("Wait for the real-time connection to reconnect.");
                    return;
                  }
                  if (!currentChannel) {
                    notify("Select a conversation before starting a video call.");
                    return;
                  }
                  setCallMode((prev) => (prev === "video" ? null : "video"));
                }}
                title={callMode === "video" ? "End video call" : "Start video call directly"}
                aria-label="Start video call"
              >
                <Icon name="video" />
              </button>

              <span className="header-separator" />
              <button className={`icon-button ${showDetails ? 'pressed' : ''}`} onClick={() => setShowDetails(!showDetails)} title="Toggle details panel" aria-label="Toggle details panel">
                <Icon name="inbox" />
              </button>

              <div className="header-menu-wrap" ref={headerMenuRef}>
                <button
                  className={`icon-button ${showHeaderMenu ? 'pressed' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !showHeaderMenu;
                    closeAllPopovers();
                    setShowHeaderMenu(next);
                  }}
                  title="Channel options"
                  aria-label="Channel options"
                >
                  <Icon name="more" />
                </button>

                {showHeaderMenu && (
                  <div className="header-popover-menu" onClick={e => e.stopPropagation()}>
                    {viewMode === 'workspace' && activeWorkspace && (
                      <button
                        type="button"
                        className="popover-item"
                        onClick={() => {
                          setShowHeaderMenu(false);
                          setShowNewChat(true);
                        }}
                      >
                        <Icon name="plus" size={14} />
                        <span>Share Workspace Invite</span>
                      </button>
                    )}
                    {viewMode === 'workspace' && activeWorkspace && canManageWorkspace && (
                      <button
                        type="button"
                        className="popover-item"
                        onClick={() => {
                          setShowHeaderMenu(false);
                          openEditWorkspace();
                        }}
                      >
                        <Icon name="settings" size={14} />
                        <span>Workspace Settings</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="popover-item"
                      onClick={() => {
                        setShowHeaderMenu(false);
                        setShowMicModal(true);
                      }}
                    >
                      <Icon name="phone" size={14} />
                      <span>Microphone & Audio Test</span>
                    </button>
                    <button
                      type="button"
                      className="popover-item"
                      onClick={() => {
                        setShowHeaderMenu(false);
                        setShowDetails(v => !v);
                      }}
                    >
                      <Icon name="inbox" size={14} />
                      <span>{showDetails ? 'Hide Details Panel' : 'Show Details Panel'}</span>
                    </button>
                    {viewMode === 'workspace' && currentChannel && canManageChannels && (isVoiceChannel || totalTextChannelsCount > 1) && (
                      <>
                        <div className="popover-divider" />
                        <button
                          type="button"
                          className="popover-item danger-item"
                          onClick={() => {
                            setShowHeaderMenu(false);
                            deleteChannelById(currentChannel);
                          }}
                        >
                          <Icon name="trash" size={14} />
                          <span>Delete {isVoiceChannel ? '🔊 ' : '#'}{currentChannel.name}</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>

          {callMode && currentChannel && (
            <VoiceCallTest
              key={currentChannel._id}
              socket={socketRef.current}
              channelId={currentChannel._id}
              initialMode={callMode}
              onClose={() => setCallMode(null)}
            />
          )}

          {/* MESSAGES LIST */}
          <div className="message-area">
            <div className="intro-note">
              <span className="intro-star">✳</span>
              <p>
                <strong>
                  {viewMode === 'dms'
                    ? `Direct Conversation with @${activeDMUser?.username || 'User'}`
                    : `Welcome to ${isVoiceChannel ? '🔊 ' : '#'}${activeChannel}`}
                </strong>
                {' '}
                {isVoiceChannel
                  ? 'Drop-in voice, video, screen share, and text chat for participants.'
                  : 'Real-time messaging, replies, pins, attachments, reactions, voice & video.'}
              </p>
              {isVoiceChannel && !callMode && (
                <button
                  type="button"
                  className="primary-pill-btn"
                  style={{ marginLeft: 'auto', padding: '6px 12px', fontSize: '11px' }}
                  onClick={() => setCallMode('voice')}
                >
                  Join Voice
                </button>
              )}
            </div>

            {hasMoreMessages && !channelSearch && (
              <div className="load-older-row">
                <button
                  type="button"
                  className="secondary-pill-btn"
                  disabled={loadingOlder}
                  onClick={loadOlderMessages}
                >
                  {loadingOlder ? 'Loading older messages…' : '↑ Load older messages'}
                </button>
              </div>
            )}

            {loadingMessages && <p className="empty-state">Loading messages…</p>}
            {!loadingMessages && user && !visibleMessages.length && (
              <p className="empty-state">
                {channelSearch
                  ? `No messages match "${channelSearch}".`
                  : 'No messages yet. Send a message, paste an image, or drop a file below to start.'}
              </p>
            )}

            {visibleMessages.map((msg, index) => {
              const currentDay = msg.createdAt ? new Date(msg.createdAt).toDateString() : '';
              const prevDay = index > 0 && visibleMessages[index - 1].createdAt
                ? new Date(visibleMessages[index - 1].createdAt).toDateString()
                : '';
              const showDayDivider = Boolean(currentDay) && currentDay !== prevDay;
              const isEditing = String(editingMessageId) === String(msg.id);
              const canPinMsg = viewMode === 'dms' || canModerate;
              const canDeleteMsg = msg.mine || (viewMode === 'workspace' && canModerate);

              return (
                <Fragment key={msg.id}>
                  {showDayDivider && (
                    <div className="day-divider">
                      <span />
                      <p>{formatDayLabel(msg.createdAt)}</p>
                      <span />
                    </div>
                  )}
                  <article className={`message ${msg.mine ? 'mine' : ''} ${msg.pinned ? 'is-pinned' : ''}`}>
                    <div className={`avatar message-avatar ${msg.color}`}>{msg.initials}</div>
                    <div className="message-content">
                      {msg.replyTo && (
                        <div className="message-reply-quote">
                          <Icon name="reply" size={12} />
                          <strong>@{msg.replyTo.author?.username || 'Original'}</strong>
                          <span>{msg.replyTo.content || (msg.replyTo.hasAttachment ? '📎 Attachment' : 'Message')}</span>
                        </div>
                      )}

                      <div className="message-meta">
                        <strong>{msg.author}</strong>
                        <time>{msg.time}</time>
                        {msg.editedAt && <span className="edited-tag">(edited)</span>}
                        {msg.pinned && <span className="pinned-tag">📌 Pinned</span>}
                        {msg.mine && <span className="edited-mark" title="Sent">✓✓</span>}
                      </div>

                      {isEditing ? (
                        <div className="message-edit-box">
                          <input
                            autoFocus
                            value={editingText}
                            onChange={e => setEditingText(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                saveEditedMessage(msg.id);
                              } else if (e.key === 'Escape') {
                                setEditingMessageId(null);
                              }
                            }}
                          />
                          <div className="message-edit-actions">
                            <button type="button" className="primary-pill-btn" onClick={() => saveEditedMessage(msg.id)}>Save</button>
                            <button type="button" className="secondary-pill-btn" onClick={() => setEditingMessageId(null)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        msg.text && <p>{renderMessageText(msg.text, user?.username)}</p>
                      )}

                      {/* Rich Media & File Attachments */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="message-attachments">
                          {msg.attachments.map((att, idx) => {
                            const mediaUrl = resolveMediaUrl(att.url);
                            const isImg = att.contentType?.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(att.url);
                            const isVid = att.contentType?.startsWith('video/') || /\.(mp4|webm)$/i.test(att.url);
                            const isAud = att.contentType?.startsWith('audio/') || /\.(mp3|wav|ogg)$/i.test(att.url);

                            if (isImg) {
                              return (
                                <div key={idx} className="attachment-image-card" onClick={() => setLightboxImage(mediaUrl)}>
                                  <img src={mediaUrl} alt={att.filename || 'Attachment'} className="attachment-image" loading="lazy" />
                                  <span className="attachment-zoom-pill">🔍 Click to zoom</span>
                                </div>
                              );
                            }
                            if (isVid) {
                              return (
                                <video key={idx} src={mediaUrl} controls preload="metadata" className="attachment-video-player" />
                              );
                            }
                            if (isAud) {
                              return (
                                <div key={idx} className="attachment-audio-card">
                                  <span className="attachment-file-name">{att.filename || 'Audio clip'}</span>
                                  <audio src={mediaUrl} controls preload="metadata" className="attachment-audio-player" />
                                </div>
                              );
                            }
                            return (
                              <a key={idx} href={mediaUrl} download={att.filename} target="_blank" rel="noreferrer" className="attachment-file-card">
                                <Icon name="paperclip" size={18} />
                                <div className="attachment-file-info">
                                  <span className="attachment-file-name">{att.filename || 'Download file'}</span>
                                  <span className="attachment-file-size">{att.size ? `${Math.max(1, Math.round(att.size / 1024))} KB` : 'File'}</span>
                                </div>
                              </a>
                            );
                          })}
                        </div>
                      )}

                      {/* Reactions & Hover Message Action Toolbar */}
                      <div className="reaction-row">
                        {msg.reactions?.map((r) => {
                          const hasReacted = r.users?.some((uid) => String(uid) === String(user?.id));
                          return (
                            <button
                              key={r.emoji}
                              type="button"
                              className={`reaction-pill ${hasReacted ? 'reacted' : ''}`}
                              onClick={() => reactToMessage(msg.id, r.emoji)}
                              title={hasReacted ? `Remove ${r.emoji}` : `React with ${r.emoji}`}
                            >
                              {r.emoji} <span>{r.users?.length || 0}</span>
                            </button>
                          );
                        })}
                        <div className="reaction-picker-inline">
                          {['✨', '❤️', '👍', '🔥', '😂'].map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              className="reaction-emoji-btn"
                              onClick={() => reactToMessage(msg.id, emoji)}
                              title={`React with ${emoji}`}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>

                        <div className="message-action-toolbar">
                          <button
                            type="button"
                            className="msg-action-btn"
                            onClick={() => {
                              setReplyingTo(msg);
                              composerRef.current?.focus();
                            }}
                            title="Reply"
                            aria-label="Reply"
                          >
                            <Icon name="reply" size={13} />
                          </button>
                          {msg.mine && (
                            <button
                              type="button"
                              className="msg-action-btn"
                              onClick={() => startEditingMessage(msg)}
                              title="Edit message"
                              aria-label="Edit message"
                            >
                              <Icon name="edit" size={13} />
                            </button>
                          )}
                          {canPinMsg && (
                            <button
                              type="button"
                              className={`msg-action-btn ${msg.pinned ? 'active' : ''}`}
                              onClick={() => handleTogglePin(msg.id)}
                              title={msg.pinned ? 'Unpin message' : 'Pin message'}
                              aria-label="Pin message"
                            >
                              <Icon name="pin" size={13} />
                            </button>
                          )}
                          {canDeleteMsg && (
                            <button
                              type="button"
                              className="msg-action-btn danger"
                              onClick={() => handleDeleteMessage(msg.id)}
                              title="Delete message"
                              aria-label="Delete message"
                            >
                              <Icon name="trash" size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                </Fragment>
              );
            })}

            {typingUsers.length > 0 && (
              <div className="typing-row">
                <div className="typing-avatars">
                  {typingUsers.slice(0, 2).map(person => (
                    <span key={person.userId} className="avatar peach">{person.username.slice(0, 2).toUpperCase()}</span>
                  ))}
                </div>
                <span className="typing-dots"><i /><i /><i /></span>
                <span>{typingUsers.map(p => p.username).join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* COMPOSER */}
          <form className="composer" onSubmit={sendMessage}>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              accept=".png,.jpg,.jpeg,.gif,.webp,.mp4,.webm,.mp3,.wav,.ogg,.pdf,.txt,.md,.csv,.json,.zip"
              style={{ display: 'none' }}
            />

            {replyingTo && (
              <div className="composer-reply-banner">
                <Icon name="reply" size={13} />
                <span>
                  Replying to <strong>@{replyingTo.author}</strong>:{' '}
                  {(replyingTo.text || 'Attachment').slice(0, 65)}
                </span>
                <button type="button" onClick={() => setReplyingTo(null)} title="Cancel reply">×</button>
              </div>
            )}

            {pendingAttachment && (
              <div className="composer-attachment-preview">
                {pendingAttachment.contentType.startsWith("image/") ? (
                  <img src={pendingAttachment.dataUrl} alt="Preview" className="composer-preview-thumb" />
                ) : (
                  <div className="composer-preview-fileicon"><Icon name="paperclip" size={20} /></div>
                )}
                <div className="composer-preview-meta">
                  <span className="composer-preview-name">{pendingAttachment.filename}</span>
                  <span className="composer-preview-size">{Math.max(1, Math.round(pendingAttachment.size / 1024))} KB</span>
                </div>
                <button
                  type="button"
                  className="composer-preview-remove"
                  onClick={() => setPendingAttachment(null)}
                  title="Remove attachment"
                >
                  ×
                </button>
              </div>
            )}

            <button
              type="button"
              className="composer-plus"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach file"
              title="Attach image, audio, video, or document"
            >
              <Icon name="paperclip" size={16} />
            </button>

            <textarea
              ref={composerRef}
              rows={1}
              value={message}
              onPaste={handleComposerPaste}
              onChange={e => {
                const value = e.target.value;
                setMessage(value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                const channel = currentChannel;
                const socket = socketRef.current;
                if (channel && socket?.connected) {
                  if (value.trim()) socket.emit('typing:start', channel._id);
                  clearTimeout(typingTimerRef.current);
                  typingTimerRef.current = setTimeout(() => socket.emit('typing:stop', channel._id), 1200);
                }
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (message.trim() || pendingAttachment) {
                    sendMessage(e);
                  }
                }
              }}
              placeholder={`Message ${viewMode === 'dms' ? '@' + (activeDMUser?.username || 'user') : (isVoiceChannel ? '🔊 ' : '#') + activeChannel}... (@username to mention)`}
              aria-label="Write a message"
            />

            <div className="emoji-picker-wrap" ref={emojiPickerRef}>
              <button
                type="button"
                className={`composer-tool ${showEmojiPicker ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const next = !showEmojiPicker;
                  closeAllPopovers();
                  setShowEmojiPicker(next);
                }}
                aria-label="Pick emoji"
                title="Pick emoji"
              >
                <Icon name="smile" size={18} />
              </button>

              {showEmojiPicker && (
                <div className="emoji-popover" onClick={e => e.stopPropagation()}>
                  {COMPOSER_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className="emoji-popover-btn"
                      onClick={() => {
                        setMessage(v => v + emoji);
                        composerRef.current?.focus();
                      }}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              className="send-button"
              type="submit"
              disabled={!message.trim() && !pendingAttachment}
              aria-label="Send message"
            >
              <Icon name="send" size={17} />
            </button>

            <div className="composer-hint"><kbd>↵</kbd> to send <span>·</span> <kbd>⇧ ↵</kbd> new line</div>
          </form>
        </section>
      )}

      {/* RIGHT DETAILS PANEL */}
      {showDetails && (
        <>
          <div
            className={`sidebar-resizer ${isDraggingDetails ? 'active' : ''}`}
            onMouseDown={startDetailsResize}
            title="Drag to resize details"
          />
          <aside className="details-panel">
            <div className="details-top">
              <span>{viewMode === 'dms' ? 'DIRECT MESSAGES' : 'WORKSPACE DETAILS'}</span>
              <button className="icon-button subtle" onClick={() => setShowDetails(false)} aria-label="Close details">×</button>
            </div>

            <div className="group-cover">
              <div className="cover-orbit orbit-one" />
              <div className="cover-orbit orbit-two" />
              <div className="cover-star">✳</div>
              <span className="cover-word">
                {viewMode === 'dms'
                  ? (activeDMUser ? `@${activeDMUser.username}` : 'Direct')
                  : (activeWorkspace?.name || 'ConnectCord')}
                <span>.</span>
              </span>
              <span className="cover-caption">
                {viewMode === 'dms'
                  ? (activeDMUser ? getStatusLabel(targetDMStatus) : 'Private 1-on-1 conversations')
                  : (activeWorkspace ? `${channelItems.length} ${channelItems.length === 1 ? 'channel' : 'channels'} · ${effectiveRole.toUpperCase()}` : 'Real-time communication')}
              </span>
            </div>

            {!user ? (
              <div className="details-about">
                <div className="about-title">
                  <h2>ConnectCord</h2>
                  <span className="verified-dot">✦</span>
                </div>
                <p>Sign in to view workspace members, roles, online presence, and invite codes.</p>
                <button className="primary-button" onClick={() => setAuthMode('login')}>
                  Sign in <span>↗</span>
                </button>
              </div>
            ) : viewMode === 'dms' ? (
              activeDMUser ? (
                <div className="details-about">
                  <div className="about-title">
                    <h2>@{activeDMUser.username}</h2>
                    <span className="verified-dot">✦</span>
                  </div>
                  <p>{activeDMUser.bio || activeDMUser.email || 'Direct message participant'}</p>
                  <div className="about-stats">
                    <div>
                      <strong>{targetDMStatus === 'online' ? 'Online' : targetDMStatus === 'idle' ? 'Away' : targetDMStatus === 'dnd' ? 'DND' : 'Offline'}</strong>
                      <span>Status</span>
                    </div>
                    <div>
                      <strong>{messages.length}</strong>
                      <span>Messages</span>
                    </div>
                    <div>
                      <strong>{messagesTodayCount}</strong>
                      <span>Today</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="details-about">
                  <div className="about-title">
                    <h2>Direct Messages</h2>
                    <span className="verified-dot">✦</span>
                  </div>
                  <p>Select any registered member on the left to open a private conversation or start a direct voice or video call.</p>
                  <div className="about-stats">
                    <div>
                      <strong>{registeredUsers.length}</strong>
                      <span>People</span>
                    </div>
                    <div>
                      <strong>{registeredUsers.filter(u => getUserStatus(u.id) !== 'offline').length}</strong>
                      <span>Online</span>
                    </div>
                    <div>
                      <strong>{dmConversations.length}</strong>
                      <span>Active DMs</span>
                    </div>
                  </div>
                </div>
              )
            ) : activeWorkspace ? (
              <>
                <div className="details-about">
                  <div className="about-title">
                    <h2>{activeWorkspace.name}</h2>
                    <span className="verified-dot">✦</span>
                    {canManageWorkspace && (
                      <button
                        type="button"
                        className="icon-button subtle"
                        style={{ marginLeft: 'auto', width: '24px', height: '24px' }}
                        onClick={openEditWorkspace}
                        title="Edit workspace settings"
                      >
                        <Icon name="edit" size={13} />
                      </button>
                    )}
                  </div>
                  <p>{activeWorkspace.description || 'Real-time workspace for messaging, voice, video, and screen sharing.'}</p>
                  <div className="about-stats">
                    <div><strong>{workspaceMembers.length || 1}</strong><span>members</span></div>
                    <div><strong>{workspaceMembers.filter(m => getUserStatus(m._id) !== 'offline').length}</strong><span>online now</span></div>
                    <div><strong>{messagesTodayCount}</strong><span>today</span></div>
                  </div>
                </div>

                <div className="members-section">
                  <div className="member-head">
                    <h3>Workspace Members</h3>
                    <span>{workspaceMembers.length || 1}</span>
                  </div>
                  {workspaceMembers.map(m => {
                    const status = getUserStatus(m._id);
                    const isMe = String(m._id) === String(user?.id);
                    const memberRole = getMemberRoleInWorkspace(activeWorkspace, m._id);
                    const canChangeThisRole =
                      !isMe &&
                      memberRole !== 'owner' &&
                      (effectiveRole === 'owner' || (effectiveRole === 'admin' && memberRole !== 'admin'));
                    const canKickThisMember =
                      !isMe &&
                      memberRole !== 'owner' &&
                      effectiveRole !== 'member' &&
                      (ROLE_RANK[effectiveRole] || 0) > (ROLE_RANK[memberRole] || 0);

                    return (
                      <div className="member-row" key={m._id || m.username}>
                        <span className="avatar avatar-orange">
                          {(m.username || '?').slice(0, 2).toUpperCase()}
                          <i className={`presence ${status === 'offline' ? '' : status}`} />
                        </span>
                        <span className="member-copy">
                          <strong className="member-name-line">
                            <span>{m.username}{isMe ? ' (You)' : ''}</span>
                            {memberRole !== 'member' && (
                              <span className={`role-badge role-${memberRole}`}>
                                {memberRole === 'moderator' ? 'MOD' : memberRole.toUpperCase()}
                              </span>
                            )}
                          </strong>
                          <small>{m.bio || getStatusLabel(status)}</small>
                        </span>

                        {!isMe && (
                          <div className="member-actions">
                            {canChangeThisRole && (
                              <select
                                className="member-role-select"
                                value={memberRole}
                                onChange={(e) => handleChangeMemberRole(m._id, e.target.value)}
                                title="Assign workspace role"
                                aria-label={`Role for ${m.username}`}
                              >
                                {effectiveRole === 'owner' && <option value="admin">Admin</option>}
                                <option value="moderator">Mod</option>
                                <option value="member">Member</option>
                              </select>
                            )}
                            <button
                              className="member-more"
                              onClick={() => {
                                setViewMode('dms');
                                setActiveDMUser({ id: m._id, username: m.username, email: m.email, bio: m.bio });
                              }}
                              title={`Message @${m.username}`}
                            >
                              <Icon name="send" size={13} />
                            </button>
                            {canKickThisMember && (
                              <button
                                className="member-more kick-btn"
                                onClick={() => handleKickMember(m._id, m.username)}
                                title={`Remove ${m.username} from workspace`}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {effectiveRole === 'owner' ? (
                  <div className="workspace-danger-section">
                    <div className="danger-heading">
                      <span>WORKSPACE OWNER CONTROLS</span>
                    </div>
                    <button
                      className="workspace-delete-btn"
                      onClick={() => deleteWorkspaceById(activeWorkspace._id, activeWorkspace.name)}
                      title="Permanently delete this workspace and all channels"
                    >
                      <Icon name="trash" size={15} />
                      <span>Delete Workspace</span>
                    </button>
                  </div>
                ) : (
                  <div className="workspace-danger-section">
                    <button
                      className="workspace-delete-btn"
                      onClick={handleLeaveWorkspace}
                      title="Leave this workspace"
                    >
                      <Icon name="leave" size={15} />
                      <span>Leave Workspace</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="details-about">
                <div className="about-title">
                  <h2>No Workspace Selected</h2>
                  <span className="verified-dot">✦</span>
                </div>
                <p>Create a workspace or join an existing one with an invite code to collaborate with others.</p>
                <button className="primary-button" onClick={createWorkspace}>
                  Create workspace <span>+</span>
                </button>
                <button className="secondary-button" onClick={joinWorkspace}>
                  Join with invite code <span>↗</span>
                </button>
              </div>
            )}

            <div className="details-footer">
              <span className="footer-asterisk">✳</span>
              <span>ConnectCord<br />Real-time communication</span>
              <button
                onClick={() => {
                  if (!user) setAuthMode('login');
                  else if (viewMode === 'workspace' && activeWorkspace) setShowNewChat(true);
                  else openAccountSettings();
                }}
                aria-label={viewMode === 'workspace' && activeWorkspace ? 'Workspace invite code' : 'Account details'}
                title={viewMode === 'workspace' && activeWorkspace ? 'Workspace invite code' : 'Account details'}
              >
                <Icon name="settings" size={17} />
              </button>
            </div>
          </aside>
        </>
      )}

      {/* CREATE / EDIT WORKSPACE, JOIN WORKSPACE, CREATE CHANNEL MODAL */}
      {actionModal && (
        <div className="modal-backdrop" onClick={() => setActionModal(null)}>
          <section className="modal-card auth-card" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setActionModal(null)}>×</button>
            <span className="modal-kicker">
              {actionModal === 'create-workspace'
                ? 'NEW WORKSPACE'
                : actionModal === 'edit-workspace'
                ? 'WORKSPACE SETTINGS'
                : actionModal === 'join-workspace'
                ? 'JOIN WORKSPACE'
                : `NEW CHANNEL IN ${activeWorkspace?.name?.toUpperCase() || 'WORKSPACE'}`}
            </span>
            <h2>
              {actionModal === 'create-workspace'
                ? 'Create a workspace'
                : actionModal === 'edit-workspace'
                ? 'Edit workspace'
                : actionModal === 'join-workspace'
                ? 'Join with invite code'
                : 'Create a channel'}
            </h2>
            <p>
              {actionModal === 'create-workspace'
                ? 'Includes #general text chat and a dedicated 🔊 voice-lounge out of the box.'
                : actionModal === 'edit-workspace'
                ? 'Update your workspace name or description for all members.'
                : actionModal === 'join-workspace'
                ? 'Paste the 8-character invite code shared by a workspace member.'
                : 'Choose Text or Voice & Video channel and give it a clear name.'}
            </p>
            <form onSubmit={submitActionModal}>
              {(actionModal === 'create-workspace' || actionModal === 'edit-workspace') && (
                <>
                  <label>
                    Workspace name
                    <input
                      autoFocus
                      required
                      maxLength={60}
                      value={actionForm.name}
                      onChange={e => setActionForm(f => ({ ...f, name: e.target.value }))}
                      placeholder="e.g. Engineering Team"
                    />
                  </label>
                  <label>
                    Description (optional)
                    <input
                      maxLength={250}
                      value={actionForm.description}
                      onChange={e => setActionForm(f => ({ ...f, description: e.target.value }))}
                      placeholder="What is this space for?"
                    />
                  </label>
                </>
              )}
              {actionModal === 'join-workspace' && (
                <label>
                  Invite code
                  <input
                    autoFocus
                    required
                    value={actionForm.inviteCode}
                    onChange={e => setActionForm(f => ({ ...f, inviteCode: e.target.value.toUpperCase() }))}
                    placeholder="e.g. A1B2C3D4"
                    style={{ letterSpacing: '2px', fontFamily: 'var(--mono)' }}
                  />
                </label>
              )}
              {actionModal === 'create-channel' && (
                <>
                  <div className="channel-type-selector">
                    <button
                      type="button"
                      className={`channel-type-option ${actionForm.type !== 'voice' ? 'active' : ''}`}
                      onClick={() => setActionForm(f => ({ ...f, type: 'text' }))}
                    >
                      <Icon name="hash" size={16} />
                      <div>
                        <strong>Text Channel</strong>
                        <span>Messages, threads, files & pins</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className={`channel-type-option ${actionForm.type === 'voice' ? 'active' : ''}`}
                      onClick={() => setActionForm(f => ({ ...f, type: 'voice' }))}
                    >
                      <Icon name="volume" size={16} />
                      <div>
                        <strong>Voice & Video</strong>
                        <span>Drop-in audio, camera & screen share</span>
                      </div>
                    </button>
                  </div>
                  <label>
                    Channel name
                    <input
                      autoFocus
                      required
                      maxLength={50}
                      value={actionForm.name}
                      onChange={e => setActionForm(f => ({ ...f, name: e.target.value }))}
                      placeholder={actionForm.type === 'voice' ? 'e.g. team-standup' : 'e.g. design-review'}
                    />
                  </label>
                  <label>
                    Topic / description (optional)
                    <input
                      maxLength={200}
                      value={actionForm.description}
                      onChange={e => setActionForm(f => ({ ...f, description: e.target.value }))}
                      placeholder="Optional channel topic"
                    />
                  </label>
                </>
              )}
              <button className="primary-button" disabled={actionBusy}>
                {actionBusy
                  ? 'Please wait…'
                  : actionModal === 'create-workspace'
                  ? 'Create workspace'
                  : actionModal === 'edit-workspace'
                  ? 'Save changes'
                  : actionModal === 'join-workspace'
                  ? 'Join workspace'
                  : 'Create channel'}
                <span>↗</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {/* INVITE TO WORKSPACE MODAL */}
      {showNewChat && (
        <div className="modal-backdrop" onClick={() => setShowNewChat(false)}>
          <section className="modal-card" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowNewChat(false)}>×</button>
            <span className="modal-kicker">{user ? 'INVITE TO WORKSPACE' : 'MAKE A CONNECTION'}</span>
            <h2>{user ? (activeWorkspace ? `Invite to ${activeWorkspace.name}` : 'Create a workspace') : 'Start something good.'}</h2>
            <p>{user ? (activeWorkspace ? `Share this invite code with friends so they can join ${activeWorkspace.name} and chat or jump on voice with you:` : 'Create or select a workspace to get an invite code.') : 'Sign in or create an account to make your own space and bring your people together.'}</p>
            {user && activeWorkspace?.inviteCode && (
              <>
                <div style={{ background: 'rgba(61, 245, 166, 0.1)', border: '1px solid rgba(61, 245, 166, 0.28)', padding: '12px 16px', borderRadius: '10px', margin: '14px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <code style={{ fontSize: '18px', fontWeight: 'bold', letterSpacing: '2px', color: '#3DF5A6' }}>{activeWorkspace.inviteCode}</code>
                  <button type="button" className="primary-button" style={{ width: 'auto', padding: '6px 14px', fontSize: '13px' }} onClick={() => { navigator.clipboard?.writeText(activeWorkspace.inviteCode); notify('Invite code copied!'); setShowNewChat(false); }}>Copy <span>📋</span></button>
                </div>
                {canManageWorkspace && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleRotateInviteCode}
                  >
                    <span>Rotate / Revoke Invite Code</span>
                    <Icon name="refresh" size={14} />
                  </button>
                )}
              </>
            )}
            {user ? (
              !activeWorkspace && (
                <>
                  <button className="primary-button" onClick={() => { setShowNewChat(false); createWorkspace(); }}>Create a workspace <span>↗</span></button>
                  <button className="secondary-button" onClick={() => { setShowNewChat(false); joinWorkspace(); }}>Join with an invite code</button>
                </>
              )
            ) : (
              <>
                <button className="primary-button" onClick={() => { setShowNewChat(false); setAuthMode('register'); }}>Create your account <span>↗</span></button>
                <button className="secondary-button" onClick={() => { setShowNewChat(false); setAuthMode('login'); }}>I already have an account</button>
              </>
            )}
          </section>
        </div>
      )}

      {/* AUTH MODAL */}
      {authMode && (
        <div className="modal-backdrop" onClick={() => setAuthMode('')}>
          <section className="modal-card auth-card" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setAuthMode('')}>×</button>
            <span className="modal-kicker">WELCOME {authMode === 'register' ? 'TO CONNECTCORD' : 'BACK'}</span>
            <h2>{authMode === 'register' ? 'Create your account.' : 'Good to see you.'}</h2>
            <p>{authMode === 'register' ? 'Real-time workspaces, DMs, voice, video, and screen share.' : 'Sign in to reconnect to your workspaces and messages.'}</p>
            <form onSubmit={submitAuth}>
              {authMode === 'register' && <label>Username<input required minLength={2} maxLength={32} value={auth.username} onChange={e => setAuth({ ...auth, username: e.target.value })} placeholder="How should we call you?" /></label>}
              <label>Email address<input required type="email" value={auth.email} onChange={e => setAuth({ ...auth, email: e.target.value })} placeholder="you@example.com" /></label>
              <label>Password<input required type="password" minLength={6} value={auth.password} onChange={e => setAuth({ ...auth, password: e.target.value })} placeholder="At least 6 characters" /></label>
              <button className="primary-button" disabled={busy}>{busy ? 'One moment…' : authMode === 'register' ? 'Create account' : 'Sign in'} <span>↗</span></button>
            </form>
            <p className="auth-switch">{authMode === 'register' ? 'Already have an account?' : 'New around here?'} <button onClick={() => setAuthMode(authMode === 'register' ? 'login' : 'register')}>{authMode === 'register' ? 'Sign in' : 'Create an account'}</button></p>
          </section>
        </div>
      )}

      {/* ACCOUNT & PROFILE SETTINGS MODAL */}
      {showAccountModal && user && (
        <div className="modal-backdrop" onClick={() => setShowAccountModal(false)}>
          <section className="modal-card auth-card account-modal-card" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAccountModal(false)}>×</button>
            <span className="modal-kicker">USER PROFILE & ACCOUNT</span>
            <h2>{user.username}</h2>
            <form onSubmit={saveProfileSettings}>
              <label>
                Display username
                <input
                  required
                  minLength={2}
                  maxLength={32}
                  value={profileForm.username}
                  onChange={e => setProfileForm(f => ({ ...f, username: e.target.value }))}
                />
              </label>
              <label>
                Bio / custom status note
                <input
                  maxLength={160}
                  value={profileForm.bio}
                  onChange={e => setProfileForm(f => ({ ...f, bio: e.target.value }))}
                  placeholder="e.g. Building real-time systems 🚀"
                />
              </label>
              <div className="account-modal-body" style={{ margin: '6px 0' }}>
                <div className="account-info-group">
                  <label>EMAIL & TAG</label>
                  <span>{user.email || 'Not provided'} · #{String(user.id || user._id || '0001').slice(-6).toUpperCase()}</span>
                </div>
                <div className="account-info-group">
                  <label>REAL-TIME TRANSPORT</label>
                  <span>
                    {realtimeStatus === 'connected' ? '🟢 Socket.IO Live' : '🔴 Socket Offline'} ·{' '}
                    {sseStatus === 'connected' ? '🟢 SSE Live' : '⚪ SSE Reconnecting'}
                  </span>
                </div>
              </div>
              <button className="primary-button" type="submit" disabled={profileBusy}>
                {profileBusy ? 'Saving…' : 'Save Profile'} <span>✓</span>
              </button>
            </form>
            <div className="account-modal-footer" style={{ marginTop: '10px' }}>
              <button
                type="button"
                className="secondary-button"
                style={{ marginTop: 0 }}
                onClick={() => {
                  navigator.clipboard?.writeText(user.username);
                  notify('Username copied to clipboard!');
                }}
              >
                Copy Username
              </button>
              <button
                type="button"
                className="secondary-button"
                style={{ marginTop: 0, borderColor: 'rgba(248, 113, 113, 0.35)', color: '#FCA5A5' }}
                onClick={handleLogout}
              >
                Sign Out
              </button>
            </div>
          </section>
        </div>
      )}

      {/* MICROPHONE & AUDIO TEST MODAL */}
      {showMicModal && (
        <div className="modal-backdrop" onClick={() => setShowMicModal(false)}>
          <section className="modal-card" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowMicModal(false)}>×</button>
            <span className="modal-kicker">VOICE & AUDIO SETTINGS</span>
            <h2>Microphone Test</h2>
            <p>Check your microphone permissions, hardware stream, and voice input before joining voice or video calls.</p>
            <div style={{ padding: '16px 0' }}>
              <MicrophoneTest />
            </div>
            <button
              type="button"
              className="primary-button"
              style={{ marginTop: '14px' }}
              onClick={() => setShowMicModal(false)}
            >
              Done Testing
            </button>
          </section>
        </div>
      )}

      {/* LIGHTBOX FOR FULL SIZE IMAGES */}
      {lightboxImage && (
        <div className="lightbox-backdrop" onClick={() => setLightboxImage(null)}>
          <div className="lightbox-content" onClick={e => e.stopPropagation()}>
            <img src={lightboxImage} alt="Expanded attachment view" className="lightbox-img" />
            <button className="lightbox-close" onClick={() => setLightboxImage(null)} title="Close">×</button>
          </div>
        </div>
      )}

      {/* TOAST */}
      {toast && <div className="toast"><span>✳</span>{toast}</div>}
    </main>
  );
}

export default App;
