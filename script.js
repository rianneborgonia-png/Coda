import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, setDoc, onSnapshot, updateDoc, getDoc, collection } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { setLogLevel } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// Global utility functions for the planner
window.showMessage = (title, text) => {
    document.getElementById('message-title').textContent = title;
    document.getElementById('message-text').textContent = text;
    document.getElementById('message-container').classList.remove('hidden');
    document.getElementById('message-container').classList.add('flex');
};

window.hideMessage = () => {
    document.getElementById('message-container').classList.remove('flex');
    document.getElementById('message-container').classList.add('hidden');
};

// --- FIREBASE INITIALIZATION AND AUTHENTICATION ---
let db;
let auth;
let userId = null;
let isAuthReady = false;
let plannerData = {
    dailyTasks: [],
    schedules: [],
    deadlines: [],
    streak: { count: 0, lastUpdated: null }
};
let currentTab = 'schedules';

// Global variables from the environment
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-student-planner-app';
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Load config: Prioritize environment variable, then fallback to manual placeholder.
const environmentConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};

// For this secure environment, we rely solely on the provided environment configuration.
const firebaseConfig = environmentConfig;

if (Object.keys(firebaseConfig).length === 0) {
    showMessage('Error', 'Firebase configuration is missing. Data persistence will not work.');
} else {
    setLogLevel('Debug');
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    auth = getAuth(app);

    // This collection path is not actively used in the listeners, but kept for context.
    // const PLANNERS_COLLECTION = collection(db, 'artifacts', appId, 'users', 'userId_placeholder', 'planner_data');
    const getPlannerDocRef = (uid) => doc(db, 'artifacts', appId, 'users', uid, 'planner_data', 'data');

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            userId = user.uid;
            document.getElementById('user-id-display').textContent = `User ID: ${userId}`;
        } else {
            // If the initial token failed or doesn't exist, sign in anonymously
            try {
                const anonymousUser = await signInAnonymously(auth);
                userId = anonymousUser.user.uid;
                document.getElementById('user-id-display').textContent = `User ID: ${userId} (Anonymous)`;
            } catch (error) {
                console.error("Anonymous sign-in failed:", error);
                showMessage('Auth Error', 'Could not sign in. Data persistence disabled.');
                userId = 'unauthenticated-user'; // Fallback ID
                document.getElementById('user-id-display').textContent = `User ID: ${userId} (Unauthenticated)`;
            }
        }
        isAuthReady = true;
        console.log("Authentication ready. User ID:", userId);
        startDataListeners();
    });

    // Attempt to sign in with the custom token if provided
    if (initialAuthToken) {
        signInWithCustomToken(auth, initialAuthToken).catch(error => {
            console.error("Custom token sign-in failed, falling back to anonymous:", error);
        });
    }
}

// --- DATA MANAGEMENT FUNCTIONS ---

const startDataListeners = () => {
    if (!isAuthReady || userId === 'unauthenticated-user') return;

    const docRef = getPlannerDocRef(userId);

    // 1. Initialize data if it doesn't exist
    getDoc(docRef).then(docSnap => {
        if (!docSnap.exists()) {
            console.log("Initializing new planner data...");
            const initialData = {
                dailyTasks: [],
                schedules: [],
                deadlines: [],
                streak: { count: 0, lastUpdated: null }
            };
            setDoc(docRef, initialData).catch(e => console.error("Error setting initial doc:", e));
        }
    }).catch(e => console.error("Error checking document existence:", e));

    // 2. Set up real-time listener for all planner data
    onSnapshot(docRef, (doc) => {
        if (doc.exists()) {
            plannerData = doc.data();
            console.log("Planner Data updated:", plannerData);
            renderUI();
        } else {
            // Should not happen after initialization, but handle defensively
            plannerData = { dailyTasks: [], schedules: [], deadlines: [], streak: { count: 0, lastUpdated: null } };
            renderUI();
        }
    }, (error) => {
        console.error("Firestore onSnapshot error:", error);
        showMessage('Data Error', 'Failed to load real-time data. Check console for details.');
    });
};

const updatePlannerData = async (dataToUpdate) => {
    if (!isAuthReady || userId === 'unauthenticated-user') {
        showMessage('Save Error', 'Not signed in. Cannot save data.');
        return;
    }
    const docRef = getPlannerDocRef(userId);
    try {
        await updateDoc(docRef, dataToUpdate);
        console.log("Data updated successfully:", dataToUpdate);
    } catch (e) {
        console.error("Error updating document: ", e);
        showMessage('Save Error', 'Failed to save changes. Please try again.');
    }
};

// --- UI RENDERING ---

const renderUI = () => {
    // Render Streak
    renderStreak();

    // Render Tasks
    renderTasks();

    // Render Schedules
    renderSchedules();

    // Render Deadlines
    renderDeadlines();

    // Re-apply tab state
    switchTab(currentTab, true);
};

const renderStreak = () => {
    const today = new Date().toDateString();
    const lastUpdated = plannerData.streak.lastUpdated;
    const streakCount = plannerData.streak.count || 0;
    document.getElementById('streak-display').textContent = streakCount;

    const allTasksDone = plannerData.dailyTasks.every(task => task.completed);
    const streakBtn = document.getElementById('streak-check-btn');

    streakBtn.disabled = true;

    if (allTasksDone && lastUpdated !== today) {
        streakBtn.disabled = false;
        streakBtn.textContent = 'Claim Today\'s Streak!';
        streakBtn.onclick = claimStreak;
        streakBtn.classList.remove('bg-gray-400');
        streakBtn.classList.add('bg-yellow-500', 'hover:bg-yellow-600');
    } else if (lastUpdated === today) {
        streakBtn.textContent = `Streak Claimed Today! 🎉`;
        streakBtn.classList.remove('bg-yellow-500', 'hover:bg-yellow-600');
        streakBtn.classList.add('bg-green-500', 'bg-opacity-80', 'cursor-default');
    } else if (!allTasksDone) {
        const remaining = plannerData.dailyTasks.filter(task => !task.completed).length;
        streakBtn.textContent = `Complete ${remaining} tasks to claim streak.`;
        streakBtn.classList.remove('bg-yellow-500', 'hover:bg-yellow-600');
        streakBtn.classList.add('bg-gray-400', 'cursor-default');
    } else {
        // Default loading state before data is fully ready
        streakBtn.textContent = 'Loading...';
    }
};

const claimStreak = async () => {
    const today = new Date().toDateString();
    const lastUpdated = plannerData.streak.lastUpdated;

    if (lastUpdated === today) {
        showMessage('Already Claimed', 'You have already claimed your streak for today!');
        return;
    }

    const newCount = (lastUpdated === null || isYesterday(lastUpdated)) ? (plannerData.streak.count + 1) : 1;
    
    await updatePlannerData({
        streak: { count: newCount, lastUpdated: today }
    });
    showMessage('Streak Updated!', `You've kept the streak alive! It is now ${newCount} days.`);

    // Clear completed tasks to prepare for tomorrow
    await updatePlannerData({ dailyTasks: [] });
};

const isYesterday = (dateString) => {
    const date = new Date(dateString);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return date.toDateString() === yesterday.toDateString();
};

const renderTasks = () => {
    const list = document.getElementById('tasks-list');
    list.innerHTML = ''; // Clear existing tasks

    if (plannerData.dailyTasks.length === 0) {
        list.innerHTML = '<li class="text-center text-gray-500 py-4">No tasks yet! Add one below.</li>';
        return;
    }

    plannerData.dailyTasks.forEach(task => {
        const li = document.createElement('li');
        li.className = 'flex items-center justify-between p-3 bg-gray-50 rounded-lg shadow-sm transition hover:bg-gray-100';
        
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = task.completed;
        checkbox.className = 'form-checkbox h-5 w-5 text-indigo-600 rounded cursor-pointer';
        checkbox.onclick = () => toggleTaskCompletion(task.id, !task.completed);

        const textSpan = document.createElement('span');
        textSpan.textContent = task.text;
        textSpan.className = `flex-grow mx-3 ${task.completed ? 'line-through text-gray-500' : 'text-gray-800'}`;
        
        const deleteBtn = document.createElement('button');
        deleteBtn.innerHTML = '<svg class="w-5 h-5 text-red-400 hover:text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>';
        deleteBtn.onclick = () => deleteTask(task.id);
        
        li.appendChild(checkbox);
        li.appendChild(textSpan);
        li.appendChild(deleteBtn);
        list.appendChild(li);
    });
};

const renderSchedules = () => {
    const list = document.getElementById('schedules-list');
    list.innerHTML = '';

    if (plannerData.schedules.length === 0) {
        list.innerHTML = '<li class="text-center text-gray-500 py-4">No subjects added. Click below to add one.</li>';
        return;
    }

    const sortedSchedules = plannerData.schedules.slice().sort((a, b) => {
        const daysOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        if (a.day !== b.day) {
            return daysOrder.indexOf(a.day) - daysOrder.indexOf(b.day);
        }
        return a.time.localeCompare(b.time);
    });

    sortedSchedules.forEach(schedule => {
        const li = createListItem(
            `${schedule.subject} (${schedule.day} at ${schedule.time})`,
            () => deleteSchedule(schedule.id),
            'text-teal-700 font-semibold',
            'bg-teal-50 hover:bg-teal-100'
        );
        list.appendChild(li);
    });
};

const renderDeadlines = () => {
    const list = document.getElementById('deadlines-list');
    list.innerHTML = '';

    if (plannerData.deadlines.length === 0) {
        list.innerHTML = '<li class="text-center text-gray-500 py-4">No deadlines set. Click below to add one.</li>';
        return;
    }

    const sortedDeadlines = plannerData.deadlines.slice().sort((a, b) => new Date(a.date) - new Date(b.date));

    sortedDeadlines.forEach(deadline => {
        const dateObj = new Date(deadline.date);
        const formattedDate = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        
        const daysLeft = Math.ceil((dateObj - new Date()) / (1000 * 60 * 60 * 24));
        let badgeClass = 'bg-gray-200 text-gray-700';
        if (daysLeft < 0) {
            badgeClass = 'bg-red-500 text-white';
        } else if (daysLeft <= 3) {
            badgeClass = 'bg-red-400 text-white';
        } else if (daysLeft <= 7) {
            badgeClass = 'bg-yellow-400 text-white';
        }

        const title = `${deadline.title} (${deadline.type})`;
        const subtitle = `${formattedDate} (${daysLeft < 0 ? 'Past Due' : (daysLeft === 0 ? 'Today!' : daysLeft + ' days left')})`;

        const li = createListItem(
            title,
            () => deleteDeadline(deadline.id),
            'text-pink-700 font-semibold',
            'bg-pink-50 hover:bg-pink-100',
            subtitle,
            badgeClass
        );
        list.appendChild(li);
    });
};

// Helper to create list items
const createListItem = (title, deleteFn, titleClass, liClass, subtitle = null, subtitleBadgeClass = null) => {
    const li = document.createElement('li');
    li.className = `flex items-center justify-between p-3 rounded-lg shadow-sm transition ${liClass}`;

    const contentDiv = document.createElement('div');
    
    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;
    titleSpan.className = `flex-grow ${titleClass}`;
    contentDiv.appendChild(titleSpan);

    if (subtitle) {
        const subtitleDiv = document.createElement('div');
        subtitleDiv.className = 'flex items-center mt-1 text-xs';
        
        const badge = document.createElement('span');
        badge.textContent = subtitle;
        badge.className = `px-2 py-0.5 rounded-full font-medium ${subtitleBadgeClass}`;
        subtitleDiv.appendChild(badge);

        contentDiv.appendChild(subtitleDiv);
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.innerHTML = '<svg class="w-5 h-5 text-red-400 hover:text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>';
    deleteBtn.onclick = deleteFn;

    li.appendChild(contentDiv);
    li.appendChild(deleteBtn);
    return li;
};

// --- TASK LOGIC ---

window.addTask = async () => {
    const input = document.getElementById('new-task-input');
    const text = input.value.trim();

    if (text === '') {
        showMessage('Input Required', 'Please enter a task description.');
        return;
    }

    const newTask = {
        id: Date.now().toString(), // Simple unique ID
        text: text,
        completed: false,
        addedAt: new Date().toISOString()
    };

    const currentTasks = plannerData.dailyTasks || [];
    const newTasks = [...currentTasks, newTask];

    await updatePlannerData({ dailyTasks: newTasks });
    input.value = ''; // Clear input
};

window.toggleTaskCompletion = async (taskId, completed) => {
    const updatedTasks = plannerData.dailyTasks.map(task => 
        task.id === taskId ? { ...task, completed: completed } : task
    );
    await updatePlannerData({ dailyTasks: updatedTasks });
};

const deleteTask = async (taskId) => {
    const updatedTasks = plannerData.dailyTasks.filter(task => task.id !== taskId);
    await updatePlannerData({ dailyTasks: updatedTasks });
};

// --- SCHEDULE LOGIC ---

window.showScheduleModal = () => {
    document.getElementById('schedule-modal').classList.remove('hidden');
    document.getElementById('schedule-modal').classList.add('flex');
};

window.hideScheduleModal = () => {
    document.getElementById('schedule-modal').classList.remove('flex');
    document.getElementById('schedule-modal').classList.add('hidden');
};

window.addSchedule = async () => {
    const subject = document.getElementById('schedule-subject').value.trim();
    const day = document.getElementById('schedule-day').value;
    const time = document.getElementById('schedule-time').value;

    if (!subject || !day || !time) {
        showMessage('Input Required', 'Please fill in all schedule fields.');
        return;
    }

    const newSchedule = {
        id: Date.now().toString(),
        subject: subject,
        day: day,
        time: time
    };

    const currentSchedules = plannerData.schedules || [];
    const newSchedules = [...currentSchedules, newSchedule];

    await updatePlannerData({ schedules: newSchedules });
    hideScheduleModal();
    document.getElementById('schedule-subject').value = '';
    document.getElementById('schedule-day').value = '';
    document.getElementById('schedule-time').value = '';
};

const deleteSchedule = async (scheduleId) => {
    const updatedSchedules = plannerData.schedules.filter(s => s.id !== scheduleId);
    await updatePlannerData({ schedules: updatedSchedules });
};

// --- DEADLINE LOGIC ---

window.showDeadlineModal = () => {
    document.getElementById('deadline-modal').classList.remove('hidden');
    document.getElementById('deadline-modal').classList.add('flex');
};

window.hideDeadlineModal = () => {
    document.getElementById('deadline-modal').classList.remove('flex');
    document.getElementById('deadline-modal').classList.add('hidden');
};

window.addDeadline = async () => {
    const title = document.getElementById('deadline-title').value.trim();
    const type = document.getElementById('deadline-type').value;
    const date = document.getElementById('deadline-date').value;

    if (!title || !type || !date) {
        showMessage('Input Required', 'Please fill in all deadline fields.');
        return;
    }

    const newDeadline = {
        id: Date.now().toString(),
        title: title,
        type: type,
        date: date // Format YYYY-MM-DD
    };

    const currentDeadlines = plannerData.deadlines || [];
    const newDeadlines = [...currentDeadlines, newDeadline];

    await updatePlannerData({ deadlines: newDeadlines });
    hideDeadlineModal();
    document.getElementById('deadline-title').value = '';
    document.getElementById('deadline-type').value = 'Assignment';
    document.getElementById('deadline-date').value = '';
};

const deleteDeadline = async (deadlineId) => {
    const updatedDeadlines = plannerData.deadlines.filter(d => d.id !== deadlineId);
    await updatePlannerData({ deadlines: updatedDeadlines });
};

// --- TAB LOGIC ---

window.switchTab = (tabName, force = false) => {
    if (!force && currentTab === tabName) return;
    currentTab = tabName;

    const schedulesContent = document.getElementById('content-schedules');
    const deadlinesContent = document.getElementById('content-deadlines');
    const schedulesTab = document.getElementById('tab-schedules');
    const deadlinesTab = document.getElementById('tab-deadlines');

    const activeClass = 'border-indigo-500 text-indigo-600 bg-indigo-50';
    const inactiveClass = 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300';

    if (tabName === 'schedules') {
        schedulesContent.classList.remove('hidden');
        deadlinesContent.classList.add('hidden');
        // Safely replace classes to set active state
        schedulesTab.className = schedulesTab.className.replace(inactiveClass, activeClass);
        deadlinesTab.className = deadlinesTab.className.replace(activeClass, inactiveClass);
    } else { // 'deadlines'
        schedulesContent.classList.add('hidden');
        deadlinesContent.classList.remove('hidden');
        // Safely replace classes to set active state
        deadlinesTab.className = deadlinesTab.className.replace(inactiveClass, activeClass);
        schedulesTab.className = schedulesTab.className.replace(activeClass, inactiveClass);
    }
};

