import { useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_DAILY, INITIAL_PB, MR_MAX_ACTIVITIES, MR_MAX_ACTIVITIES_OLD, MR_MAX_CHANGE_DATE, SDR_MAX_ACTIVITIES } from './constants';
import { DayStackChart, Icons, Modal, NumberInput, ProgressBar, SimpleBarChart, StackedBar, Toggle, TimeInput24 } from './components/ui';
import { getSundayDate, prefillWeek } from './weeklyGoals';


// --- sadhanas API sign-in ---
// The API only answers browsers signed in at https://api.sadhanas.app/auth
// (a year-long cookie for .sadhanas.app). Every API call goes through here so
// the cookie is always sent, and a "Sign in to sync" link appears if it's missing.
const SADHANAS_SIGN_IN_URL = 'https://api.sadhanas.app/auth';

function showSadhanasSignIn() {
    if (document.getElementById('sadhanas-signin-banner')) return;
    const banner = document.createElement('a');
    banner.id = 'sadhanas-signin-banner';
    banner.href = `${SADHANAS_SIGN_IN_URL}?return=${encodeURIComponent(location.href)}`;
    banner.textContent = 'Not syncing: sign in to sync your data →';
    banner.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:99999;' +
        'background:#2a2e34;color:#fff;padding:10px 18px;border-radius:999px;font:600 14px system-ui,sans-serif;' +
        'text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.25)';
    document.body.appendChild(banner);
}

async function sadhanasApiFetch(url, options = {}) {
    const response = await fetch(url, { ...options, credentials: 'include' });
    if (response.status === 401) showSadhanasSignIn();
    return response;
}

function App() {
            // Get today's date in local timezone
            const getLocalDateString = (dateObj = new Date()) => {
                const year = dateObj.getFullYear();
                const month = String(dateObj.getMonth() + 1).padStart(2, '0');
                const day = String(dateObj.getDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
            };

            const [selectedDate, setSelectedDate] = useState(getLocalDateString());
            const [activeTab, setActiveTab] = useState('morning');
            const [showReview, setShowReview] = useState(false);
            const [showComparison, setShowComparison] = useState(false);
            const [showWeekly, setShowWeekly] = useState(false);
            const getCurrentWeekKey = () => getLocalDateString(getSundayDate(getLocalDateString()));

            const [showGoals, setShowGoals] = useState(false);
            const [goalsTab, setGoalsTab] = useState('morning');
            const [currentGoalsWeekStart, setCurrentGoalsWeekStart] = useState(() => getSundayDate(getLocalDateString()));
            const [showRulesModal, setShowRulesModal] = useState(false);
            const [trendsTab, setTrendsTab] = useState('morning');
            const [trendsView, setTrendsView] = useState('weeks'); // 'weeks' or 'months'
            const [trendsWeekCount, setTrendsWeekCount] = useState(8);
            const [trendsRange, setTrendsRange] = useState('12m'); // '6m', '12m', or a year like '2026'

            // --- INITIAL STATE ---
            const [dailyLogs, setDailyLogs] = useState(() => {
                const saved = JSON.parse(localStorage.getItem('habits-daily'));
                return saved || {};
            });
            const [pbLogs, setPbLogs] = useState(() => {
                const saved = JSON.parse(localStorage.getItem('habits-pb'));
                return saved || {};
            });
            const [weeklyGoals, setWeeklyGoals] = useState(() => {
                const saved = JSON.parse(localStorage.getItem('habits-weekly-goals'));
                return saved || {};
            });
            const CLOUD_SYNC_URL = 'https://api.sadhanas.app/habits';
            const [syncStatus, setSyncStatus] = useState('Cloud sync ready');
            const [isSyncing, setIsSyncing] = useState(false);
            const cloudLoadedRef = useRef(false);
            const cloudSaveTimerRef = useRef(null);
            const cloudSyncStartedRef = useRef(false);
            const goalsScrollRef = useRef(null);
            const openedWeekRef = useRef(getCurrentWeekKey());

            const [showExportModal, setShowExportModal] = useState(false);
            const [exportMonth, setExportMonth] = useState(new Date().toISOString().slice(0, 7));
            const [reviewMonth, setReviewMonth] = useState(new Date().toISOString().slice(0, 7));
            const [reviewTab, setReviewTab] = useState('morning');

            useEffect(() => localStorage.setItem('habits-daily', JSON.stringify(dailyLogs)), [dailyLogs]);
            useEffect(() => localStorage.setItem('habits-pb', JSON.stringify(pbLogs)), [pbLogs]);
            useEffect(() => localStorage.setItem('habits-weekly-goals', JSON.stringify(weeklyGoals)), [weeklyGoals]);
            const getCloudPayload = () => ({
                dailyLogs,
                pbLogs,
                weeklyGoals,
                updatedAt: new Date().toISOString(),
            });

            const isCloudDataEmpty = (data) => (
                !data ||
                Object.keys(data?.dailyLogs || {}).length === 0 &&
                Object.keys(data?.pbLogs || {}).length === 0 &&
                Object.keys(data?.weeklyGoals || {}).length === 0
            );

            const saveToCloud = async (payload = getCloudPayload(), { manual = false } = {}) => {
                try {
                    if (manual) setIsSyncing(true);
                    setSyncStatus('Saving to Cloudflare...');
                    const response = await sadhanasApiFetch(CLOUD_SYNC_URL, {
                        method: 'PUT',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify(payload),
                    });

                    const result = await response.json().catch(() => ({}));
                    if (!response.ok) throw new Error(result.error || 'Cloud save failed');

                    setSyncStatus(`Saved to Cloudflare ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
                    return true;
                } catch (error) {
                    setSyncStatus(`Cloud save failed: ${error.message}`);
                    return false;
                } finally {
                    if (manual) setIsSyncing(false);
                }
            };

            const loadFromCloud = async ({ saveIfEmpty = false, manual = false } = {}) => {
                try {
                    if (manual) setIsSyncing(true);
                    setSyncStatus('Loading from Cloudflare...');
                    const response = await sadhanasApiFetch(CLOUD_SYNC_URL);

                    const data = await response.json().catch(() => null);
                    if (!response.ok) throw new Error(data?.error || 'Cloud load failed');

                    if (isCloudDataEmpty(data)) {
                        cloudLoadedRef.current = true;
                        setSyncStatus('Cloud was empty; saving this browser copy...');
                        if (saveIfEmpty) await saveToCloud(getCloudPayload());
                        return true;
                    }

                    setDailyLogs(data.dailyLogs || {});
                    setPbLogs(data.pbLogs || {});
                    // Prefill only on top of fresh cloud data, so a week set on another device is never replaced.
                    setWeeklyGoals(prefillWeek(data.weeklyGoals || {}, getCurrentWeekKey()));
                    cloudLoadedRef.current = true;
                    setSyncStatus(`Loaded from Cloudflare${data.updatedAt ? ` ${new Date(data.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`);
                    return true;
                } catch (error) {
                    cloudLoadedRef.current = false;
                    setSyncStatus(`Cloud load failed: ${error.message}`);
                    return false;
                } finally {
                    if (manual) setIsSyncing(false);
                }
            };

            useEffect(() => {
                if (cloudSyncStartedRef.current) return;
                cloudSyncStartedRef.current = true;
                loadFromCloud({ saveIfEmpty: true });
            }, []);

            // If the app was left open into a new week, reload when it's back in view so the new week gets prefilled.
            useEffect(() => {
                const handleVisible = async () => {
                    const weekKey = getCurrentWeekKey();
                    if (document.visibilityState !== 'visible' || weekKey === openedWeekRef.current) return;
                    const previousWeek = openedWeekRef.current;
                    openedWeekRef.current = weekKey;
                    if (await loadFromCloud()) setCurrentGoalsWeekStart(getSundayDate(weekKey));
                    else openedWeekRef.current = previousWeek;
                };
                document.addEventListener('visibilitychange', handleVisible);
                return () => document.removeEventListener('visibilitychange', handleVisible);
            }, []);

            useEffect(() => {
                if (!cloudLoadedRef.current) return;

                if (cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
                cloudSaveTimerRef.current = setTimeout(() => {
                    saveToCloud();
                }, 1000);

                return () => {
                    if (cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
                };
            }, [dailyLogs, pbLogs, weeklyGoals]);
            const getTheme = () => {
                if (activeTab === 'morning') return {
                    bg: 'bg-gradient-to-br from-brand-yellow/20 via-brand-orange/10 to-brand-salmon/20',
                    accent: 'from-brand-orange to-brand-salmon',
                };
                if (activeTab === 'night') return {
                    bg: 'bg-gradient-to-br from-brand-periwinkle/20 via-brand-purple/10 to-brand-blue/20',
                    accent: 'from-brand-purple to-brand-blue',
                };
                if (activeTab === 'sadhanas') return {
                    bg: 'bg-gradient-to-br from-brand-periwinkle/20 via-brand-teal/10 to-brand-purple/20',
                    accent: 'from-brand-periwinkle to-brand-purple',
                };
            };
            const theme = getTheme();

            const selectedDailyLog = dailyLogs[selectedDate] || {};
            const currentDaily = {
                ...INITIAL_DAILY,
                ...selectedDailyLog,
                mr: { ...INITIAL_DAILY.mr, ...(selectedDailyLog.mr || {}) },
                sdr: { ...INITIAL_DAILY.sdr, ...(selectedDailyLog.sdr || {}) },
                sleep: { ...INITIAL_DAILY.sleep, ...(selectedDailyLog.sleep || {}) },
                morningHabits: { ...INITIAL_DAILY.morningHabits, ...(selectedDailyLog.morningHabits || {}) },
                workdayStartNA: selectedDailyLog.workdayStartNA ?? selectedDailyLog.isWeekend ?? INITIAL_DAILY.workdayStartNA,
            };
            const currentPB = pbLogs[selectedDate] || INITIAL_PB;
            const squareIconButtonClass = 'bg-white hover:bg-stone-50 text-stone-700 w-12 h-12 rounded-xl shadow-sm border border-stone-200 flex items-center justify-center transition-all';
            const sectionCardClass = 'glass p-6 rounded-3xl border border-white/60 shadow-xl';

            const updateDaily = (updates) => {
                setDailyLogs(prev => ({
                    ...prev,
                    [selectedDate]: { ...(prev[selectedDate] || INITIAL_DAILY), ...updates }
                }));
            };

            const updatePB = (updates) => {
                setPbLogs(prev => ({
                    ...prev,
                    [selectedDate]: { ...(prev[selectedDate] || INITIAL_PB), ...updates }
                }));
            };

            const shiftDate = (days) => {
                // Safely construct date from YYYY-MM-DD components to avoid timezone related day shifts
                const parts = selectedDate.split('-').map(Number);
                const d = new Date(parts[0], parts[1] - 1, parts[2]); // YYYY, M-1, D

                // Apply the shift
                d.setDate(d.getDate() + days);

                setSelectedDate(getLocalDateString(d));
            };

            // Parse date in local timezone to avoid UTC conversion issues
            const [year, month, day] = selectedDate.split('-').map(Number);
            const displayDate = new Date(year, month - 1, day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

            // Calculate Today and Yesterday strings in local timezone
            const now = new Date();
            const todayStr = getLocalDateString(now);
            const yesterday = new Date(now);
            yesterday.setDate(yesterday.getDate() - 1);
            const yesterdayStr = getLocalDateString(yesterday);

            // --- DATA ANALYSIS ---

            const timeStrToMinutes = (t) => {
                if (!t || typeof t !== 'string' || !t.includes(':')) return null;
                const [h, m] = t.split(':').map(Number);
                if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
                return h * 60 + m;
            };

            const minutesToTimeStr = (mins) => {
                if (!Number.isFinite(mins) || mins <= 0) return '--:--';
                const normalized = ((Math.round(mins) % (24 * 60)) + (24 * 60)) % (24 * 60);
                const h = Math.floor(normalized / 60);
                const m = normalized % 60;
                return `${h}:${String(m).padStart(2, '0')}`;
            };

            const toNightMinutes = (mins) => {
                if (mins === null) return null;
                return mins < (5 * 60) ? mins + (24 * 60) : mins;
            };

            const MORNING_ROUTINE_EARLY_CUTOFF = (9 * 60) + 50;
            const WORKDAY_START_EARLY_CUTOFF = (10 * 60) + 10;

            // Night cutoffs changed on this date. Entries before it keep the old cutoffs
            // so past Early/Late labels aren't recalculated retroactively.
            const NIGHT_CUTOFF_CHANGE_DATE = '2026-08-09';
            const SHUTDOWN_ROUTINE_EARLY_CUTOFF_OLD = (22 * 60) + 45;
            const SHUTDOWN_ROUTINE_EARLY_CUTOFF_NEW = 23 * 60;
            const WORKDAY_END_EARLY_CUTOFF_OLD = 22 * 60;
            const WORKDAY_END_EARLY_CUTOFF_NEW = (22 * 60) + 45;

            const getShutdownRoutineEarlyCutoff = (dateKey) =>
                (dateKey && dateKey < NIGHT_CUTOFF_CHANGE_DATE) ? SHUTDOWN_ROUTINE_EARLY_CUTOFF_OLD : SHUTDOWN_ROUTINE_EARLY_CUTOFF_NEW;
            const getWorkdayEndEarlyCutoff = (dateKey) =>
                (dateKey && dateKey < NIGHT_CUTOFF_CHANGE_DATE) ? WORKDAY_END_EARLY_CUTOFF_OLD : WORKDAY_END_EARLY_CUTOFF_NEW;

            const getMorningRoutineMinutes = (log) => log?.mr?.na ? null : timeStrToMinutes(log?.mr?.time);
            const isMorningRoutineDone = (log) => !log?.mr?.na && (getMorningRoutineMinutes(log) !== null || Boolean(log?.mr?.done));
            const isMorningRoutineEarly = (log) => {
                const mins = getMorningRoutineMinutes(log);
                if (mins !== null) return mins < MORNING_ROUTINE_EARLY_CUTOFF;
                return Boolean(log?.mr?.early);
            };
            const getMorningRoutineStatus = (log) => isMorningRoutineDone(log) ? (isMorningRoutineEarly(log) ? 'early' : 'late') : null;
            const getMorningRoutineDisplay = (log) => {
                if (getMorningRoutineMinutes(log) !== null) {
                    return isMorningRoutineEarly(log) ? 'EARLY ' + log.mr.time : 'LATE ' + log.mr.time;
                }
                if (!log?.mr?.na && log?.mr?.done) {
                    return log?.mr?.early ? 'EARLY' : 'DONE';
                }
                return 'NO';
            };

            const getWorkdayStartMinutes = (log) => (log?.workdayStartNA ?? log?.isWeekend) ? null : timeStrToMinutes(log?.workday);
            const isWorkdayStartDone = (log) => getWorkdayStartMinutes(log) !== null;
            const isWorkdayStartEarly = (log) => {
                const mins = getWorkdayStartMinutes(log);
                return mins !== null ? mins < WORKDAY_START_EARLY_CUTOFF : false;
            };
            const getWorkdayStartStatus = (log) => isWorkdayStartDone(log) ? (isWorkdayStartEarly(log) ? 'early' : 'late') : null;

            const getShutdownRoutineMinutes = (log) => log?.sdr?.na ? null : toNightMinutes(timeStrToMinutes(log?.sdr?.time));
            const isShutdownRoutineDone = (log) => !log?.sdr?.na && (getShutdownRoutineMinutes(log) !== null || Boolean(log?.sdr?.done));
            const isShutdownRoutineEarly = (log, dateKey) => {
                const mins = getShutdownRoutineMinutes(log);
                if (mins !== null) return mins < getShutdownRoutineEarlyCutoff(dateKey);
                return Boolean(log?.sdr?.early);
            };
            const getShutdownRoutineStatus = (log, dateKey) => isShutdownRoutineDone(log) ? (isShutdownRoutineEarly(log, dateKey) ? 'early' : 'late') : null;
            const getShutdownRoutineDisplay = (log, dateKey) => {
                if (log?.sdr?.na) return 'N/A';
                if (getShutdownRoutineMinutes(log) !== null) {
                    return isShutdownRoutineEarly(log, dateKey) ? 'EARLY ' + log.sdr.time : 'LATE ' + log.sdr.time;
                }
                if (log?.sdr?.done) {
                    return log?.sdr?.early ? 'EARLY' : 'DONE';
                }
                return 'NO';
            };

            const getWorkdayEndMinutes = (log) => log?.workdayEndNA ? null : toNightMinutes(timeStrToMinutes(log?.workdayEnd));
            const isWorkdayEndDone = (log) => getWorkdayEndMinutes(log) !== null;
            const isWorkdayEndEarly = (log, dateKey) => {
                const mins = getWorkdayEndMinutes(log);
                return mins !== null ? mins < getWorkdayEndEarlyCutoff(dateKey) : false;
            };
            const getWorkdayEndStatus = (log, dateKey) => isWorkdayEndDone(log) ? (isWorkdayEndEarly(log, dateKey) ? 'early' : 'late') : null;

            const statusBadge = (status, { earlyLabel = '\u{1F426} Early Bird', lateLabel = 'Late', earlyClass = 'bg-brand-yellow/30 text-stone-700', lateClass = 'bg-brand-orange/30 text-stone-700' } = {}) => {
                if (!status) return null;
                const label = status === 'early' ? earlyLabel : lateLabel;
                const colorClass = status === 'early' ? earlyClass : lateClass;
                return <span className={`text-xs ${colorClass} px-2 py-1 rounded-md font-bold`}>{label}</span>;
            };
            const getWeekDatesFromKey = (weekKey) => {
                const days = [];
                const start = getSundayDate(weekKey);
                for (let i = 0; i < 7; i++) {
                    const d = new Date(start);
                    d.setDate(start.getDate() + i);
                    days.push(getLocalDateString(d));
                }
                return days;
            };

            const getWeeklyGoalAchievement = (tab, weekKey) => {
                const goals = weeklyGoals[weekKey] || {};
                const weekDates = getWeekDatesFromKey(weekKey);
                const countDaily = (checkFn) => weekDates.filter(date => checkFn(dailyLogs[date] || INITIAL_DAILY, date)).length;
                const countPb = (checkFn) => weekDates.filter(date => checkFn(pbLogs[date] || INITIAL_PB)).length;

                const goalSections = {
                    morning: [
                        { key: 'mrEarly', actual: countDaily(log => getMorningRoutineStatus(log) === 'early') },
                        { key: 'workdayStartEarly', actual: countDaily(log => getWorkdayStartStatus(log) === 'early') },
                        { key: 'brushTeeth', actual: countDaily(log => log.morningHabits?.brushTeeth) },
                        { key: 'faceCare', actual: countDaily(log => log.morningHabits?.faceCare) },
                        { key: 'pregabalinVitamins', actual: countDaily(log => log.morningHabits?.pregabalinVitamins) },
                        { key: 'makeBedCleanRoom', actual: countDaily(log => log.morningHabits?.makeBedCleanRoom) },
                    ],
                    night: [
                        { key: 'sdrEarly', actual: countDaily((log, date) => getShutdownRoutineStatus(log, date) === 'early') },
                        { key: 'workdayEndEarly', actual: countDaily((log, date) => getWorkdayEndStatus(log, date) === 'early') },
                        { key: 'sleepLights', actual: countDaily(log => log.sleep?.lights) },
                        { key: 'noTv', actual: countDaily(log => log.sleep?.tv) },
                        { key: 'noLateSnacks', actual: countDaily(log => log.sleep?.noLSIB) },
                        { key: 'bedtime', actual: countDaily(log => log.sleep?.bedtime) },
                    ],
                    sadhanas: [
                        { key: 'moment', actual: countPb(log => log.moment) },
                        { key: 'meditation', actual: countPb(log => log.meditation) },
                        { key: 'stretch', actual: countPb(log => log.stretch) },
                        { key: 'rooting', actual: countPb(log => log.rooting) },
                    ],
                };

                const sectionGoals = goalSections[tab] || [];
                const totalTarget = sectionGoals.reduce((sum, goal) => sum + (Number(goals[goal.key]) || 0), 0);
                if (totalTarget === 0) return null;
                const totalCompleted = sectionGoals.reduce((sum, goal) => {
                    const target = Number(goals[goal.key]) || 0;
                    return sum + (target > 0 ? Math.min(goal.actual, target) : 0);
                }, 0);
                return Math.round((totalCompleted / totalTarget) * 100);
            };
            const firstDailyDate = Object.keys(dailyLogs).sort()[0];
            const firstPbDate = Object.keys(pbLogs).sort()[0];

            const getMonthDates = (month) => {
                const [year, monthNumber] = month.split('-').map(Number);
                const dayCount = new Date(year, monthNumber, 0).getDate();
                return Array.from({ length: dayCount }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
            };

            // How many of these dates count for yes/no habits, shared by Trends and the Monthly Dashboard.
            // A blank day counts as not done, and a day marked N/A doesn't count at all.
            // Days before the first entry, days to come, and today until something is logged are left out.
            const getDayCounts = (dates) => {
                const today = getLocalDateString();
                const countDays = (logs, firstDate) => dates.filter(d => logs[d] || (firstDate && d > firstDate && d < today)).length;
                const countNA = (isNA) => dates.filter(d => dailyLogs[d] && isNA(dailyLogs[d])).length;
                return {
                    dailyDays: countDays(dailyLogs, firstDailyDate),
                    pbDays: countDays(pbLogs, firstPbDate),
                    mrNA: countNA(log => log.mr?.na),
                    sdrNA: countNA(log => log.sdr?.na),
                    workdayStartNA: countNA(log => log.workdayStartNA ?? log.isWeekend),
                    workdayEndNA: countNA(log => log.workdayEndNA),
                };
            };

            // Totals and averages for one bar in Trends (a week or a month), given all its calendar dates.
            const summarizePeriod = (dates, goalWeeks) => {
                const dailyDates = dates.filter(d => dailyLogs[d]);
                const pbDates = dates.filter(d => pbLogs[d]);
                const { dailyDays, pbDays, mrNA, sdrNA, workdayStartNA, workdayEndNA } = getDayCounts(dates);
                const percent = (count, total) => total > 0 ? Math.round((count / total) * 100) : null;
                const loggedDays = dailyDates.length || 1;
                const averageGoalAchievement = (tab) => {
                    const values = goalWeeks.map(weekKey => getWeeklyGoalAchievement(tab, weekKey)).filter(v => v !== null);
                    return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0;
                };

                let mrCount = 0, mrEarlyCount = 0, sdrCount = 0, sdrEarlyCount = 0;
                let workdayStartCount = 0, workdayStartEarlyCount = 0, workdayEndCount = 0, workdayEndEarlyCount = 0;
                let mrCompletionTimes = [], sdrCompletionTimes = [];
                let mrTotalPcts = 0, sdrTotalPcts = 0;

                let lightsCount = 0, tvCount = 0, lsibCount = 0, bedCount = 0;
                let brushTeethCount = 0, faceCareCount = 0, pregabalinVitaminsCount = 0, makeBedCleanRoomCount = 0;

                dailyDates.forEach(d => {
                    const log = dailyLogs[d];
                    if (isMorningRoutineDone(log)) {
                        mrCount++;
                        if (isMorningRoutineEarly(log)) mrEarlyCount++;
                        const mrMinutes = getMorningRoutineMinutes(log);
                        if (mrMinutes !== null) mrCompletionTimes.push(mrMinutes);
                        mrTotalPcts += Math.min(100, Math.round((log.mr.count || 0) / (log.mr.maxCount || MR_MAX_ACTIVITIES_OLD) * 100));
                    }
                    if (isShutdownRoutineDone(log)) {
                        sdrCount++;
                        if (isShutdownRoutineEarly(log, d)) sdrEarlyCount++;
                        const sdrMinutes = getShutdownRoutineMinutes(log);
                        if (sdrMinutes !== null) sdrCompletionTimes.push(sdrMinutes);
                        sdrTotalPcts += Math.min(100, Math.round((log.sdr.count || 0) / (log.sdr.maxCount || 9) * 100));
                    }
                    if (isWorkdayStartDone(log)) {
                        workdayStartCount++;
                        if (isWorkdayStartEarly(log)) workdayStartEarlyCount++;
                    }
                    if (isWorkdayEndDone(log)) {
                        workdayEndCount++;
                        if (isWorkdayEndEarly(log, d)) workdayEndEarlyCount++;
                    }
                    if (log?.sleep?.lights) lightsCount++;
                    if (log?.sleep?.tv) tvCount++;
                    if (log?.sleep?.noLSIB) lsibCount++;
                    if (log?.sleep?.bedtime) bedCount++;
                    if (log?.morningHabits?.brushTeeth) brushTeethCount++;
                    if (log?.morningHabits?.faceCare) faceCareCount++;
                    if (log?.morningHabits?.pregabalinVitamins) pregabalinVitaminsCount++;
                    if (log?.morningHabits?.makeBedCleanRoom) makeBedCleanRoomCount++;
                });

                const workdayTimes = dailyDates
                    .map(d => dailyLogs[d])
                    .map(log => getWorkdayStartMinutes(log))
                    .filter(v => v !== null);

                const workdayAvgMin = workdayTimes.length
                    ? Math.round(workdayTimes.reduce((a, b) => a + b, 0) / workdayTimes.length)
                    : 0;

                const workdayEndTimes = dailyDates
                    .map(d => dailyLogs[d])
                    .map(log => getWorkdayEndMinutes(log))
                    .filter(v => v !== null);

                const workdayEndAvgMin = workdayEndTimes.length
                    ? Math.round(workdayEndTimes.reduce((a, b) => a + b, 0) / workdayEndTimes.length)
                    : 0;

                const mrCompletionAvgMin = mrCompletionTimes.length
                    ? Math.round(mrCompletionTimes.reduce((a, b) => a + b, 0) / mrCompletionTimes.length)
                    : 0;

                const sdrCompletionAvgMin = sdrCompletionTimes.length
                    ? Math.round(sdrCompletionTimes.reduce((a, b) => a + b, 0) / sdrCompletionTimes.length)
                    : 0;

                let momentCount = 0, meditationCount = 0, stretchCount = 0, rootingCount = 0;
                pbDates.forEach(d => {
                    const log = pbLogs[d];
                    if (log?.moment) momentCount++;
                    if (log?.meditation) meditationCount++;
                    if (log?.stretch) stretchCount++;
                    if (log?.rooting) rootingCount++;
                });

                return {
                    // Number of days each yes/no habit was done
                    days: {
                        mr: mrCount, mrEarly: mrEarlyCount, workdayStart: workdayStartCount, workdayEarly: workdayStartEarlyCount,
                        sdr: sdrCount, sdrEarly: sdrEarlyCount, workdayEnd: workdayEndCount, workdayEndEarly: workdayEndEarlyCount,
                        brushTeeth: brushTeethCount, faceCare: faceCareCount,
                        pregabalinVitamins: pregabalinVitaminsCount, makeBedCleanRoom: makeBedCleanRoomCount,
                        lights: lightsCount, tv: tvCount, lsib: lsibCount, bedtime: bedCount,
                        moment: momentCount, meditation: meditationCount, stretch: stretchCount, rooting: rootingCount,
                    },
                    naDays: {
                        mr: mrNA, mrEarly: mrNA, sdr: sdrNA, sdrEarly: sdrNA,
                        workdayStart: workdayStartNA, workdayEarly: workdayStartNA,
                        workdayEnd: workdayEndNA, workdayEndEarly: workdayEndNA,
                    },
                    morningGoals: averageGoalAchievement('morning'),
                    nightGoals: averageGoalAchievement('night'),
                    sadhanasGoals: averageGoalAchievement('sadhanas'),
                    workdayAvgMin,
                    workdayEndAvgMin,
                    workdayStart: percent(workdayStartCount, dailyDays - workdayStartNA),
                    workdayEnd: percent(workdayEndCount, dailyDays - workdayEndNA),
                    workdayEarly: percent(workdayStartEarlyCount, dailyDays - workdayStartNA),
                    workdayEndEarly: percent(workdayEndEarlyCount, dailyDays - workdayEndNA),
                    mrCompletionAvgMin,
                    sdrCompletionAvgMin,
                    mr: percent(mrCount, dailyDays - mrNA),
                    mrEarly: percent(mrEarlyCount, dailyDays - mrNA),
                    mrAvg: Math.round(mrTotalPcts / loggedDays),
                    sdr: percent(sdrCount, dailyDays - sdrNA),
                    sdrEarly: percent(sdrEarlyCount, dailyDays - sdrNA),
                    sdrAvg: Math.round(sdrTotalPcts / loggedDays),
                    lights: percent(lightsCount, dailyDays),
                    tv: percent(tvCount, dailyDays),
                    lsib: percent(lsibCount, dailyDays),
                    bedtime: percent(bedCount, dailyDays),
                    brushTeeth: percent(brushTeethCount, dailyDays),
                    faceCare: percent(faceCareCount, dailyDays),
                    pregabalinVitamins: percent(pregabalinVitaminsCount, dailyDays),
                    makeBedCleanRoom: percent(makeBedCleanRoomCount, dailyDays),
                    moment: percent(momentCount, pbDays),
                    meditation: percent(meditationCount, pbDays),
                    stretch: percent(stretchCount, pbDays),
                    rooting: percent(rootingCount, pbDays),
                };
            };
            const allTrends = useMemo(() => {
                const allDates = [...Object.keys(dailyLogs), ...Object.keys(pbLogs), ...Object.keys(weeklyGoals)].sort();
                if (allDates.length === 0) return [];
                // Every month from the first entry to the latest, including any left completely blank.
                const lastMonth = [allDates[allDates.length - 1], getLocalDateString()].sort()[1].slice(0, 7);
                const [firstYear, firstMonth] = allDates[0].split('-').map(Number);
                const months = [];
                for (let start = new Date(firstYear, firstMonth - 1, 1); getLocalDateString(start).slice(0, 7) <= lastMonth; start = new Date(start.getFullYear(), start.getMonth() + 1, 1)) {
                    const month = getLocalDateString(start).slice(0, 7);
                    months.push({
                        month,
                        label: start.toLocaleDateString('en-US', { month: 'short' }),
                        inProgress: month === getLocalDateString().slice(0, 7),
                        ...summarizePeriod(getMonthDates(month), Object.keys(weeklyGoals).filter(d => d.startsWith(month))),
                    });
                }
                return months;
            }, [dailyLogs, pbLogs, weeklyGoals]);
            const trendsYears = [...new Set(allTrends.map(t => t.month.slice(0, 4)))].sort().reverse();
            const monthTrends = useMemo(() => {
                if (trendsRange === '6m' || trendsRange === '12m') {
                    const monthCount = trendsRange === '6m' ? 6 : 12;
                    const [y, mo] = getLocalDateString().split('-').map(Number);
                    const start = new Date(y, mo - monthCount, 1);
                    const startMonth = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
                    return allTrends.filter(t => t.month >= startMonth);
                }
                return allTrends.filter(t => t.month.startsWith(trendsRange));
            }, [allTrends, trendsRange]);

            const thisWeekKey = getCurrentWeekKey();
            const weekTrends = useMemo(() => {
                const firstLoggedDate = [firstDailyDate, firstPbDate].filter(Boolean).sort()[0];
                const weeks = [];
                for (let i = trendsWeekCount - 1; i >= 0; i--) {
                    const start = getSundayDate(thisWeekKey);
                    start.setDate(start.getDate() - i * 7);
                    const weekKey = getLocalDateString(start);
                    const dates = getWeekDatesFromKey(weekKey);
                    if (!firstLoggedDate || dates[6] < firstLoggedDate) continue;

                    const summary = summarizePeriod(dates, [weekKey]);
                    // Averages with nothing logged, or no goals set, show as "–" rather than 0.
                    ['morning', 'night', 'sadhanas'].forEach(tab => {
                        summary[`${tab}Goals`] = getWeeklyGoalAchievement(tab, weekKey);
                    });
                    if (!dates.some(d => dailyLogs[d])) {
                        ['mrCompletionAvgMin', 'sdrCompletionAvgMin', 'workdayAvgMin', 'workdayEndAvgMin', 'mrAvg', 'sdrAvg'].forEach(key => {
                            summary[key] = null;
                        });
                    }

                    weeks.push({
                        label: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                        inProgress: weekKey === thisWeekKey,
                        goals: weeklyGoals[weekKey] || {},
                        ...summary,
                    });
                }
                return weeks;
            }, [dailyLogs, pbLogs, weeklyGoals, trendsWeekCount, thisWeekKey]);

            const trends = trendsView === 'weeks' ? weekTrends : monthTrends;
            const trendData = (key) => trends.map(t => ({ label: t.label, value: t[key], inProgress: t.inProgress }));
            // Yes/no habits: days out of 7 with the week's goal in Weeks, percentages in Months.
            // goalKey is the habit's key in weeklyGoals; leave it out if the habit has no goal.
            const habitTrendChart = (title, key, color, goalKey) => trendsView === 'weeks'
                ? <DayStackChart title={title} color={color} data={weekTrends.map(t => ({
                    label: t.label,
                    value: t.days[key],
                    naDays: t.naDays[key] || 0,
                    goal: goalKey ? Number(t.goals[goalKey]) || 0 : 0,
                    inProgress: t.inProgress,
                }))} />
                : <SimpleBarChart title={title} data={trendData(key)} color={color} chartMax={100} />;

            const getReviewStats = (month) => {
                const dailyDates = Object.keys(dailyLogs).filter(d => d.startsWith(month));
                const pbDates = Object.keys(pbLogs).filter(d => d.startsWith(month));
                const { dailyDays, pbDays, mrNA, sdrNA, workdayStartNA, workdayEndNA } = getDayCounts(getMonthDates(month));

                const workdayTimes = dailyDates
                    .map(d => getWorkdayStartMinutes(dailyLogs[d]))
                    .filter(v => v !== null);
                const avgWorkday = workdayTimes.length > 0
                    ? Math.round(workdayTimes.reduce((a, b) => a + b, 0) / workdayTimes.length)
                    : 0;
                const avgWorkdayStr = minutesToTimeStr(avgWorkday);

                const workdayEndTimes = dailyDates
                    .map(d => getWorkdayEndMinutes(dailyLogs[d]))
                    .filter(v => v !== null);
                const avgWorkdayEnd = workdayEndTimes.length > 0
                    ? Math.round(workdayEndTimes.reduce((a, b) => a + b, 0) / workdayEndTimes.length)
                    : 0;
                const avgWorkdayEndStr = minutesToTimeStr(avgWorkdayEnd);

                const mrCompletionTimes = dailyDates
                    .map(d => getMorningRoutineMinutes(dailyLogs[d]))
                    .filter(v => v !== null);
                const avgMrCompletion = mrCompletionTimes.length > 0
                    ? Math.round(mrCompletionTimes.reduce((a, b) => a + b, 0) / mrCompletionTimes.length)
                    : 0;
                const avgMrCompletionStr = minutesToTimeStr(avgMrCompletion);

                const sdrCompletionTimes = dailyDates
                    .map(d => getShutdownRoutineMinutes(dailyLogs[d]))
                    .filter(v => v !== null);
                const avgSdrCompletion = sdrCompletionTimes.length > 0
                    ? Math.round(sdrCompletionTimes.reduce((a, b) => a + b, 0) / sdrCompletionTimes.length)
                    : 0;
                const avgSdrCompletionStr = minutesToTimeStr(avgSdrCompletion);

                const mrEarly = dailyDates.filter(d => getMorningRoutineStatus(dailyLogs[d]) === 'early').length;
                const mrLate = dailyDates.filter(d => getMorningRoutineStatus(dailyLogs[d]) === 'late').length;
                const workdayStartEarly = dailyDates.filter(d => getWorkdayStartStatus(dailyLogs[d]) === 'early').length;
                const workdayStartLate = dailyDates.filter(d => getWorkdayStartStatus(dailyLogs[d]) === 'late').length;
                const sdrEarly = dailyDates.filter(d => getShutdownRoutineStatus(dailyLogs[d], d) === 'early').length;
                const sdrLate = dailyDates.filter(d => getShutdownRoutineStatus(dailyLogs[d], d) === 'late').length;
                const workdayEndEarly = dailyDates.filter(d => getWorkdayEndStatus(dailyLogs[d], d) === 'early').length;
                const workdayEndLate = dailyDates.filter(d => getWorkdayEndStatus(dailyLogs[d], d) === 'late').length;

                let lights = 0, tv = 0, lsib = 0, bed = 0;
                let morningHabits = { brushTeeth: 0, faceCare: 0, pregabalinVitamins: 0, makeBedCleanRoom: 0 };
                dailyDates.forEach(d => {
                    const log = dailyLogs[d];
                    if (log?.sleep?.lights) lights++;
                    if (log?.sleep?.tv) tv++;
                    if (log?.sleep?.noLSIB) lsib++;
                    if (log?.sleep?.bedtime) bed++;
                    if (log?.morningHabits?.brushTeeth) morningHabits.brushTeeth++;
                    if (log?.morningHabits?.faceCare) morningHabits.faceCare++;
                    if (log?.morningHabits?.pregabalinVitamins) morningHabits.pregabalinVitamins++;
                    if (log?.morningHabits?.makeBedCleanRoom) morningHabits.makeBedCleanRoom++;
                });

                let pbCounts = { moment: 0, meditation: 0, stretch: 0, rooting: 0 };
                pbDates.forEach(d => {
                    const l = pbLogs[d];
                    if (l.moment) pbCounts.moment++;
                    if (l.meditation) pbCounts.meditation++;
                    if (l.stretch) pbCounts.stretch++;
                    if (l.rooting) pbCounts.rooting++;
                });

                return {
                    avgWorkdayStr, avgWorkdayEndStr, avgMrCompletionStr, avgSdrCompletionStr,
                    totalDays: dailyDays, pbDays,
                    mr: { early: mrEarly, late: mrLate, days: dailyDays - mrNA },
                    workdayStart: { early: workdayStartEarly, late: workdayStartLate, days: dailyDays - workdayStartNA },
                    sdr: { early: sdrEarly, late: sdrLate, days: dailyDays - sdrNA },
                    workdayEnd: { early: workdayEndEarly, late: workdayEndLate, days: dailyDays - workdayEndNA },
                    sleep: { lights, tv, lsib, bed },
                    morningHabits,
                    pb: pbCounts
                };
            };            const reviewStats = getReviewStats(reviewMonth);

            const generateMarkdown = (type) => {
                const dates = Object.keys(type === 'daily' ? dailyLogs : pbLogs)
                    .filter(d => d.startsWith(exportMonth))
                    .sort();
                if (dates.length === 0) return `No data found for ${exportMonth}`;
                const monthName = new Date(exportMonth + '-02').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

                if (type === 'daily') {
                    let md = `### Daily Habits Tracker - ${monthName}\n\n`;
                    md += `| Date | Workday | MR Time | MR # | SDR | SDR # | Sleep lights | Sleep TV | No LSIB | Bedtime |\n|---|---|---|---|---|---|---|---|---|---|\n`;
                    dates.forEach(date => {
                        const l = dailyLogs[date];
                        const dateStr = new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
                        md += `| ${dateStr} | ${(l.workdayStartNA ?? l.isWeekend) ? 'N/A' : (l.workday || '')} | ${getMorningRoutineDisplay(l)} | ${l.mr.count > 0 ? l.mr.count + '/14' : ''} | ${getShutdownRoutineDisplay(l, date)} | ${l.sdr.count > 0 ? l.sdr.count + '/9' : ''} | ${l.sleep.lights ? 'YES' : 'NO'} | ${l.sleep.tv ? 'YES' : 'NO'} | ${l.sleep.noLSIB ? 'YES' : 'NO'} | ${l.sleep.bedtime ? 'YES' : 'NO'} |\n`;
                    });
                    return md;
                } else {
                    let md = `### Sadhanas - ${monthName}\n\n`;
                    md += `| Date | Moment | Meditation | Stretch/Walk | Rooting |\n|---|---|---|---|---|\n`;
                    dates.forEach(date => {
                        const l = pbLogs[date];
                        const dateStr = new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
                        md += `| ${dateStr} | ${l.moment ? '☑️' : '❌'} | ${l.meditation ? '☑️' : '❌'} | ${l.stretch ? '☑️' : '❌'} | ${l.rooting ? '☑️' : '❌'} |\n`;
                    });
                    return md;
                }
            };

            const downloadFile = (content, filename, type = 'text/markdown') => {
                const blob = new Blob([content], { type });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                a.click();
            };

            const handleBackup = () => {
                const backup = { dailyLogs, pbLogs, weeklyGoals, date: new Date().toISOString() };
                downloadFile(JSON.stringify(backup, null, 2), `habits_backup_${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
            };

            const handleRestore = (e) => {
                const file = e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (event) => {
                    try {
                        const data = JSON.parse(event.target.result);
                        if (data.dailyLogs) setDailyLogs(data.dailyLogs);
                        if (data.pbLogs) setPbLogs(data.pbLogs);
                        alert('Data imported successfully!');
                        setShowExportModal(false);
                    } catch (err) { alert('Invalid backup file'); }
                };
                reader.readAsText(file);
            };

            // --- WEEKLY DASHBOARD SCREEN ---
            const WeeklyScreen = () => {
                const [currentWeekStart, setCurrentWeekStart] = useState(() => getSundayDate(selectedDate));
                const [weeklyTab, setWeeklyTab] = useState('morning');

                const weekDates = useMemo(() => {
                    const days = [];
                    const start = new Date(currentWeekStart);
                    for (let i = 0; i < 7; i++) {
                        const d = new Date(start);
                        d.setDate(start.getDate() + i);
                        days.push(getLocalDateString(d));
                    }
                    return days;
                }, [currentWeekStart]);

                const weekLabel = useMemo(() => {
                    const end = new Date(currentWeekStart);
                    end.setDate(end.getDate() + 6);
                    const opt = { month: 'short', day: 'numeric' };
                    return `${currentWeekStart.toLocaleDateString('en-US', opt)} - ${end.toLocaleDateString('en-US', opt)}`;
                }, [currentWeekStart]);

                const weekWorkdayTimes = weekDates
                    .map(d => dailyLogs[d])
                    .map(log => getWorkdayStartMinutes(log))
                    .filter(v => v !== null);

                const weekWorkdayAvgMin = weekWorkdayTimes.length
                    ? Math.round(weekWorkdayTimes.reduce((a, b) => a + b, 0) / weekWorkdayTimes.length)
                    : 0;

                const weekWorkdayAvgStr = minutesToTimeStr(weekWorkdayAvgMin);

                const weekWorkdayEndTimes = weekDates
                    .map(d => dailyLogs[d])
                    .map(log => getWorkdayEndMinutes(log))
                    .filter(v => v !== null);

                const weekWorkdayEndAvgMin = weekWorkdayEndTimes.length
                    ? Math.round(weekWorkdayEndTimes.reduce((a, b) => a + b, 0) / weekWorkdayEndTimes.length)
                    : 0;

                const weekWorkdayEndAvgStr = minutesToTimeStr(weekWorkdayEndAvgMin);

                const weekMrCompletionTimes = weekDates
                    .map(d => dailyLogs[d])
                    .map(log => getMorningRoutineMinutes(log))
                    .filter(v => v !== null);

                const weekMrCompletionAvgMin = weekMrCompletionTimes.length
                    ? Math.round(weekMrCompletionTimes.reduce((a, b) => a + b, 0) / weekMrCompletionTimes.length)
                    : 0;

                const weekMrCompletionAvgStr = minutesToTimeStr(weekMrCompletionAvgMin);

                const weekSdrCompletionTimes = weekDates
                    .map(d => dailyLogs[d])
                    .map(log => getShutdownRoutineMinutes(log))
                    .filter(v => v !== null);

                const weekSdrCompletionAvgMin = weekSdrCompletionTimes.length
                    ? Math.round(weekSdrCompletionTimes.reduce((a, b) => a + b, 0) / weekSdrCompletionTimes.length)
                    : 0;

                const weekSdrCompletionAvgStr = minutesToTimeStr(weekSdrCompletionAvgMin);

                const shiftWeek = (weeks) => {
                    const newStart = new Date(currentWeekStart);
                    newStart.setDate(newStart.getDate() + (weeks * 7));
                    setCurrentWeekStart(newStart);
                };

                const WeeklyRow = ({ label, dates, logs, checkFn, colorClass, emptyClass = "bg-stone-100 border-stone-200", isRitual = false, dataKey = "" }) => (
                    <div className="flex items-center justify-between py-4 border-b border-stone-100 last:border-0">
                        <span className="font-bold text-stone-600 text-sm w-32 md:w-48 truncate pr-2">{label}</span>
                        <div className="flex gap-1 md:gap-3 flex-1 justify-between max-w-md">
                            {dates.map((date) => {
                                const log = logs[date] || (weeklyTab === 'sadhanas' ? INITIAL_PB : INITIAL_DAILY);
                                const status = checkFn(log, date);

                                let boxClass = emptyClass;
                                let content = null;

                                if (isRitual) {
                                    const count = (log[dataKey] && log[dataKey].count) || 0;

                                    if (status === 'early') {
                                        boxClass = `bg-${colorClass} border-${colorClass}`;
                                        if (count > 0) content = <span className="text-white font-bold text-xs">{count}</span>;
                                    } else if (status === 'late' || status === true) {
                                        boxClass = `bg-${colorClass}/40 border-${colorClass}`;
                                        if (count > 0) content = <span className={`text-${colorClass} font-bold text-xs brightness-50`}>{count}</span>;
                                    }
                                } else if (status === 'late' || status === true) {
                                    boxClass = `bg-${colorClass} border-${colorClass}`;
                                }

                                return (
                                    <div key={date} className="flex flex-col items-center gap-1">
                                        <div
                                            className={`w-8 h-8 md:w-10 md:h-10 rounded-lg border-2 transition-all flex items-center justify-center ${boxClass} ${status ? 'shadow-sm' : ''}`}
                                            title={date}
                                        >
                                            {content}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                );

                return (
                    <div className="fixed inset-0 bg-stone-50 z-50 overflow-y-auto animate-fade-in">
                        <div className="max-w-5xl mx-auto px-4 pt-4 pb-24 md:px-8 md:pt-8 md:pb-36">
                            <div className="flex flex-col md:flex-row justify-between items-center mb-8 gap-4 bg-white p-4 rounded-3xl shadow-sm border border-stone-200">
                                <h2 className="text-2xl font-bold text-stone-800 flex items-center gap-3">
                                    <span className="bg-brand-mint/20 text-brand-mint p-2 rounded-xl"><Icons.Week /></span>
                                    Weekly Dashboard
                                </h2>

                                <div className="flex items-center gap-4 bg-stone-100 p-1 rounded-xl">
                                    <button onClick={() => shiftWeek(-1)} className="p-2 hover:bg-white rounded-lg transition-all"><Icons.ChevronLeft /></button>
                                    <span className="font-bold text-stone-600 min-w-[140px] text-center">{weekLabel}</span>
                                    <button onClick={() => shiftWeek(1)} className="p-2 hover:bg-white rounded-lg transition-all"><Icons.ChevronRight /></button>
                                </div>

                                <button onClick={() => setShowWeekly(false)} className="bg-stone-200 hover:bg-stone-300 p-2 rounded-full transition-colors text-stone-500 absolute top-4 right-4 md:static"><Icons.X /></button>
                            </div>

                            <div className="flex gap-4 mb-6">
                                <button
                                    onClick={() => setWeeklyTab('morning')}
                                    className={`flex-1 py-3 rounded-xl font-bold transition-all ${weeklyTab === 'morning' ? 'bg-brand-orange text-white shadow-md' : 'bg-white text-stone-400 hover:bg-stone-50'}`}
                                >
                                    Morning
                                </button>
                                <button
                                    onClick={() => setWeeklyTab('night')}
                                    className={`flex-1 py-3 rounded-xl font-bold transition-all ${weeklyTab === 'night' ? 'bg-brand-purple text-white shadow-md' : 'bg-white text-stone-400 hover:bg-stone-50'}`}
                                >
                                    Night
                                </button>
                                <button
                                    onClick={() => setWeeklyTab('sadhanas')}
                                    className={`flex-1 py-3 rounded-xl font-bold transition-all ${weeklyTab === 'sadhanas' ? 'bg-brand-periwinkle text-white shadow-md' : 'bg-white text-stone-400 hover:bg-stone-50'}`}
                                >
                                    Sadhanas
                                </button>
                            </div>

                            {(weeklyTab === 'morning' || weeklyTab === 'night') && (
                                <div className="bg-white p-6 rounded-3xl shadow-sm border border-stone-100 mb-6">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="bg-stone-50 rounded-2xl p-4">
                                            <div className="text-xs font-bold text-stone-400 uppercase tracking-widest">
                                                {weeklyTab === 'morning' ? 'Avg MR Completed' : 'Avg SDR Completed'}
                                            </div>
                                            <div className="text-3xl font-extrabold text-stone-800 mt-2">
                                                {weeklyTab === 'morning' ? weekMrCompletionAvgStr : weekSdrCompletionAvgStr}
                                            </div>
                                            <div className="text-sm text-stone-400 font-bold mt-1">
                                                Based on {(weeklyTab === 'morning' ? weekMrCompletionTimes.length : weekSdrCompletionTimes.length)} logged time{(weeklyTab === 'morning' ? weekMrCompletionTimes.length : weekSdrCompletionTimes.length) === 1 ? '' : 's'}
                                            </div>
                                        </div>

                                        <div className="bg-stone-50 rounded-2xl p-4">
                                            <div className="text-xs font-bold text-stone-400 uppercase tracking-widest">
                                                {weeklyTab === 'morning' ? 'Avg Workday Start' : 'Avg Workday End'}
                                            </div>
                                            <div className="text-3xl font-extrabold text-stone-800 mt-2">
                                                {weeklyTab === 'morning' ? weekWorkdayAvgStr : weekWorkdayEndAvgStr}
                                            </div>
                                            <div className="text-sm text-stone-400 font-bold mt-1">
                                                Based on {(weeklyTab === 'morning' ? weekWorkdayTimes.length : weekWorkdayEndTimes.length)} logged time{(weeklyTab === 'morning' ? weekWorkdayTimes.length : weekWorkdayEndTimes.length) === 1 ? '' : 's'}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div className="bg-white p-6 rounded-3xl shadow-sm border border-stone-100">
                                <div className="flex items-center justify-between pr-0 md:pr-2 pb-4 border-b border-stone-100">
                                    <span className="w-32 md:w-48" aria-hidden="true"></span>
                                    <div className="flex gap-1 md:gap-3 flex-1 justify-between max-w-md">
                                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
                                            <div key={i} className="w-8 md:w-10 text-center font-bold text-stone-400 uppercase text-xs">{d}</div>
                                        ))}
                                    </div>
                                </div>

                                {weeklyTab === 'morning' && (
                                    <div className="space-y-1 pt-3">
                                        <div className="text-xs font-bold text-stone-400 uppercase tracking-[0.2em] pt-2 pb-1">Morning Routine</div>
                                        <WeeklyRow label="MR Completed" dates={weekDates} logs={dailyLogs} isRitual={true} dataKey="mr" checkFn={l => getMorningRoutineStatus(l)} colorClass="brand-orange" />
                                        <WeeklyRow label="Workday Start" dates={weekDates} logs={dailyLogs} isRitual={true} checkFn={l => getWorkdayStartStatus(l)} colorClass="brand-mint" />
                                        <div className="border-t border-dashed border-stone-200 my-2"></div>
                                        <div className="text-xs font-bold text-stone-400 uppercase tracking-[0.2em] pt-2 pb-1">Habits</div>
                                        <WeeklyRow label="Brush teeth" dates={weekDates} logs={dailyLogs} checkFn={l => l.morningHabits?.brushTeeth} colorClass="brand-orange" />
                                        <WeeklyRow label="Face-care routine" dates={weekDates} logs={dailyLogs} checkFn={l => l.morningHabits?.faceCare} colorClass="brand-yellow" />
                                        <WeeklyRow label="Pregabalin & vitamins" dates={weekDates} logs={dailyLogs} checkFn={l => l.morningHabits?.pregabalinVitamins} colorClass="brand-pink" />
                                        <WeeklyRow label="Make bed & clean room" dates={weekDates} logs={dailyLogs} checkFn={l => l.morningHabits?.makeBedCleanRoom} colorClass="brand-teal" />
                                    </div>
                                )}
                                {weeklyTab === 'night' && (
                                    <div className="space-y-1 pt-3">
                                        <div className="text-xs font-bold text-stone-400 uppercase tracking-[0.2em] pt-2 pb-1">Shutdown Routine</div>
                                        <WeeklyRow label="SDR Completed" dates={weekDates} logs={dailyLogs} isRitual={true} dataKey="sdr" checkFn={(l, date) => getShutdownRoutineStatus(l, date)} colorClass="purple-400" />
                                        <WeeklyRow label="Workday End" dates={weekDates} logs={dailyLogs} isRitual={true} checkFn={(l, date) => getWorkdayEndStatus(l, date)} colorClass="violet-400" />
                                        <div className="border-t border-dashed border-stone-200 my-2"></div>
                                        <div className="text-xs font-bold text-stone-400 uppercase tracking-[0.2em] pt-2 pb-1">Habits</div>
                                        <WeeklyRow label="Sleep Lights Off" dates={weekDates} logs={dailyLogs} checkFn={l => l.sleep?.lights} colorClass="indigo-400" />
                                        <WeeklyRow label="No TV / Sound" dates={weekDates} logs={dailyLogs} checkFn={l => l.sleep?.tv} colorClass="blue-400" />
                                        <WeeklyRow label="No Late Snacks" dates={weekDates} logs={dailyLogs} checkFn={l => l.sleep?.noLSIB} colorClass="cyan-400" />
                                        <WeeklyRow label="Bedtime < 12" dates={weekDates} logs={dailyLogs} checkFn={l => l.sleep?.bedtime} colorClass="teal-400" />
                                    </div>
                                )}
                                {weeklyTab === 'sadhanas' && (
                                    <div className="space-y-1 pt-3">
                                        <WeeklyRow label="Morning Moment" dates={weekDates} logs={pbLogs} checkFn={l => l.moment} colorClass="brand-yellow" />
                                        <WeeklyRow label="Meditation" dates={weekDates} logs={pbLogs} checkFn={l => l.meditation} colorClass="brand-pink" />
                                        <WeeklyRow label="Stretch / Walk" dates={weekDates} logs={pbLogs} checkFn={l => l.stretch} colorClass="brand-teal" />
                                        <WeeklyRow label="Rooting" dates={weekDates} logs={pbLogs} checkFn={l => l.rooting} colorClass="brand-purple" />
                                    </div>
                                )}
                            </div>
                            <div className="mt-6 text-center text-stone-400 text-xs font-bold uppercase tracking-widest">
                                Tip: Faded boxes indicate "Late" completion. Numbers indicate # of activities.
                            </div>
                        </div>
                    </div>
                );
            };

            // --- WEEKLY GOALS SCREEN ---
            const WeeklyGoalsScreen = () => {
                const currentWeekStart = currentGoalsWeekStart;
                const setCurrentWeekStart = setCurrentGoalsWeekStart;

                const weekDates = (() => {
                    const days = [];
                    const start = new Date(currentWeekStart);
                    for (let i = 0; i < 7; i++) {
                        const d = new Date(start);
                        d.setDate(start.getDate() + i);
                        days.push(getLocalDateString(d));
                    }
                    return days;
                })();

                const weekKey = getLocalDateString(currentWeekStart);
                const currentWeekKey = getCurrentWeekKey();
                const isCurrentWeek = weekKey >= currentWeekKey;
                const weekGoals = weeklyGoals[weekKey] || {};

                const weekLabel = (() => {
                    const end = new Date(currentWeekStart);
                    end.setDate(end.getDate() + 6);
                    const opt = { month: 'short', day: 'numeric' };
                    return `${currentWeekStart.toLocaleDateString('en-US', opt)} - ${end.toLocaleDateString('en-US', opt)}`;
                })();

                const shiftWeek = (weeks) => {
                    const newStart = new Date(currentWeekStart);
                    newStart.setDate(newStart.getDate() + (weeks * 7));
                    setCurrentWeekStart(newStart);
                };

                const prevWeekStart = new Date(currentWeekStart);
                prevWeekStart.setDate(prevWeekStart.getDate() - 7);
                const prevWeekKey = getLocalDateString(prevWeekStart);
                const prevWeekGoals = weeklyGoals[prevWeekKey] || {};

                const countDaily = (checkFn) => weekDates.filter(date => checkFn(dailyLogs[date] || INITIAL_DAILY, date)).length;
                const countPb = (checkFn) => weekDates.filter(date => checkFn(pbLogs[date] || INITIAL_PB)).length;

                const goalSections = {
                    morning: [
                        { key: 'mrEarly', label: 'MR Completed Early', actual: countDaily(log => getMorningRoutineStatus(log) === 'early'), color: 'from-brand-orange to-brand-salmon' },
                        { key: 'workdayStartEarly', label: 'Workday Start Early', actual: countDaily(log => getWorkdayStartStatus(log) === 'early'), color: 'from-brand-mint to-brand-teal' },
                        { key: 'brushTeeth', label: 'Brush teeth', actual: countDaily(log => log.morningHabits?.brushTeeth), color: 'from-brand-orange to-brand-salmon' },
                        { key: 'faceCare', label: 'Face-care routine', actual: countDaily(log => log.morningHabits?.faceCare), color: 'from-brand-yellow to-brand-orange' },
                        { key: 'pregabalinVitamins', label: 'Pregabalin & vitamins', actual: countDaily(log => log.morningHabits?.pregabalinVitamins), color: 'from-brand-salmon to-brand-pink' },
                        { key: 'makeBedCleanRoom', label: 'Make bed & clean room', actual: countDaily(log => log.morningHabits?.makeBedCleanRoom), color: 'from-brand-mint to-brand-teal' },
                    ],
                    night: [
                        { key: 'sdrEarly', label: 'SDR Completed Early', actual: countDaily((log, date) => getShutdownRoutineStatus(log, date) === 'early'), color: 'from-purple-400 to-purple-600' },
                        { key: 'workdayEndEarly', label: 'Workday End Early', actual: countDaily((log, date) => getWorkdayEndStatus(log, date) === 'early'), color: 'from-violet-400 to-violet-600' },
                        { key: 'sleepLights', label: 'Sleep Lights Off', actual: countDaily(log => log.sleep?.lights), color: 'from-indigo-400 to-indigo-600' },
                        { key: 'noTv', label: 'No TV / Soundscapes', actual: countDaily(log => log.sleep?.tv), color: 'from-blue-400 to-blue-600' },
                        { key: 'noLateSnacks', label: 'No Late Snacks', actual: countDaily(log => log.sleep?.noLSIB), color: 'from-cyan-400 to-cyan-600' },
                        { key: 'bedtime', label: 'Bedtime < Midnight', actual: countDaily(log => log.sleep?.bedtime), color: 'from-teal-400 to-teal-600' },
                    ],
                    sadhanas: [
                        { key: 'moment', label: 'Morning Moment', actual: countPb(log => log.moment), color: 'from-brand-yellow to-brand-orange' },
                        { key: 'meditation', label: 'Meditation', actual: countPb(log => log.meditation), color: 'from-brand-salmon to-brand-pink' },
                        { key: 'stretch', label: 'Stretch / Walk', actual: countPb(log => log.stretch), color: 'from-brand-mint to-brand-teal' },
                        { key: 'rooting', label: 'Rooting', actual: countPb(log => log.rooting), color: 'from-brand-purple to-brand-periwinkle' },
                    ],
                };

                const activeGoals = goalSections[goalsTab];
                const allGoals = Object.values(goalSections).flat();
                const totalTarget = allGoals.reduce((sum, goal) => sum + (Number(weekGoals[goal.key]) || 0), 0);
                const totalCompleted = allGoals.reduce((sum, goal) => {
                    const target = Number(weekGoals[goal.key]) || 0;
                    return sum + (target > 0 ? Math.min(goal.actual, target) : 0);
                }, 0);
                const totalProgressPct = totalTarget > 0 ? Math.round((totalCompleted / totalTarget) * 100) : 0;
                const tabTarget = activeGoals.reduce((sum, goal) => sum + (Number(weekGoals[goal.key]) || 0), 0);
                const tabCompleted = activeGoals.reduce((sum, goal) => {
                    const target = Number(weekGoals[goal.key]) || 0;
                    return sum + (target > 0 ? Math.min(goal.actual, target) : 0);
                }, 0);
                const tabProgressPct = tabTarget > 0 ? Math.round((tabCompleted / tabTarget) * 100) : 0;
                const goalsSet = activeGoals.filter(goal => (Number(weekGoals[goal.key]) || 0) > 0).length;
                const goalsMet = activeGoals.filter(goal => {
                    const target = Number(weekGoals[goal.key]) || 0;
                    return target > 0 && goal.actual >= target;
                }).length;
                const updateGoal = (goalKey, value) => {
                    const target = Math.max(0, Math.min(7, Number(value) || 0));
                    const scrollTop = goalsScrollRef.current?.scrollTop || 0;
                    setWeeklyGoals(prev => ({
                        ...prev,
                        [weekKey]: {
                            ...(prev[weekKey] || {}),
                            [goalKey]: target,
                        },
                    }));
                    requestAnimationFrame(() => {
                        if (goalsScrollRef.current) goalsScrollRef.current.scrollTop = scrollTop;
                    });
                };

                const GoalRow = ({ goal }) => {
                    const target = Number(weekGoals[goal.key]) || 0;
                    const prevTarget = Number(prevWeekGoals[goal.key]) || 0;
                    const diff = target - prevTarget;
                    const progress = target > 0 ? Math.min(100, Math.round((goal.actual / target) * 100)) : 0;
                    const isMet = target > 0 && goal.actual >= target;

                    const vsLastWeek = target > 0 && prevTarget > 0
                        ? diff === 0 ? 'same as last week' : `${diff > 0 ? '+' : ''}${diff} vs last week`
                        : null;

                    return (
                        <div className={`py-3 transition-all ${isMet ? 'bg-brand-mint/5 rounded-xl px-3 -mx-3' : ''}`}>
                            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                                <div className="flex-1">
                                    <div className="flex items-center justify-between gap-3 mb-2">
                                        <h3 className="font-bold text-stone-800">{goal.label}</h3>
                                        <span className={`text-xs font-bold rounded-full px-3 py-1 ${isMet ? 'bg-brand-mint text-white' : target > 0 ? 'bg-stone-100 text-stone-500' : 'bg-stone-50 text-stone-400'}`}>
                                            {target > 0 ? `${goal.actual}/${target}` : `${goal.actual}/0`}
                                        </span>
                                    </div>
                                    <div className="h-3 bg-stone-100 rounded-full overflow-hidden shadow-inner">
                                        <div className={`h-full bg-gradient-to-r ${goal.color} rounded-full transition-all duration-500`} style={{ width: `${progress}%` }}></div>
                                    </div>
                                    <div className="text-[10px] text-stone-400 uppercase tracking-wide mt-1">
                                        {target > 0 ? (isMet ? 'Goal met' : `${Math.max(target - goal.actual, 0)} more to go`) : 'No goal set'}
                                    </div>
                                </div>

                                <div className="flex flex-col items-center gap-1">
                                    <label className="flex items-center gap-2 bg-stone-50 border border-stone-200 rounded-xl px-3 py-2">
                                        <span className="text-xs font-bold text-stone-400 uppercase">Goal</span>
                                        <input
                                            type="number"
                                            min="0"
                                            max="7"
                                            value={target}
                                            onChange={(e) => updateGoal(goal.key, e.target.value)}
                                            className="w-14 bg-transparent text-center font-extrabold text-stone-800 outline-none"
                                        />
                                    </label>
                                    {vsLastWeek && <span className="text-xs text-stone-400">{vsLastWeek}</span>}
                                </div>
                            </div>
                        </div>
                    );
                };

                return (
                    <div ref={goalsScrollRef} className="fixed inset-0 bg-stone-50 z-50 overflow-y-auto animate-fade-in">
                        <div className="max-w-5xl mx-auto px-4 pb-24 md:px-8 md:pb-36">
                            {/* Stays in view while scrolling; the background hides the goals passing behind it */}
                            <div className="sticky top-0 z-10 bg-stone-50 pt-4 md:pt-8 pb-4 mb-4">
                                <div className="flex flex-col md:flex-row justify-between items-center gap-4 bg-white p-4 rounded-3xl shadow-sm border border-stone-200">
                                    <h2 className="text-2xl font-bold text-stone-800 flex items-center gap-3">
                                        <span className="bg-brand-yellow/20 text-brand-orange p-2 rounded-xl"><Icons.Target /></span>
                                        Weekly Goals
                                    </h2>

                                    <div className="flex items-center gap-4 bg-stone-100 p-1 rounded-xl">
                                        <button onClick={() => shiftWeek(-1)} className="p-2 hover:bg-white rounded-lg transition-all"><Icons.ChevronLeft /></button>
                                        <span className="font-bold text-stone-600 min-w-[140px] text-center">{weekLabel}</span>
                                        <button onClick={() => shiftWeek(1)} disabled={isCurrentWeek} aria-label="Next week" className={`p-2 rounded-lg transition-all ${isCurrentWeek ? 'text-stone-300 cursor-default' : 'hover:bg-white'}`}><Icons.ChevronRight /></button>
                                    </div>

                                    <button onClick={() => setShowGoals(false)} className="bg-stone-200 hover:bg-stone-300 p-2 rounded-full transition-colors text-stone-500 absolute top-4 right-4 md:static"><Icons.X /></button>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 mb-6">
                                <div className="w-10 shrink-0" />
                                <div className="flex-1 grid grid-cols-2 md:grid-cols-4 gap-4">
                                    <div className="bg-white p-5 rounded-3xl shadow-sm border border-stone-100">
                                        <div className="text-xs font-bold uppercase tracking-widest text-stone-400">Goals Set</div>
                                        <div className="text-3xl font-extrabold text-stone-800 mt-2">{goalsSet}</div>
                                    </div>
                                    <div className="bg-white p-5 rounded-3xl shadow-sm border border-stone-100">
                                        <div className="text-xs font-bold uppercase tracking-widest text-stone-400">Goals Met</div>
                                        <div className="text-3xl font-extrabold text-brand-mint mt-2">{goalsMet}</div>
                                    </div>
                                    <div className="bg-white p-5 rounded-3xl shadow-sm border border-stone-100">
                                        <div className="text-xs font-bold uppercase tracking-widest text-stone-400">Progress</div>
                                        <div className="text-3xl font-extrabold text-stone-800 mt-2">{tabProgressPct}%</div>
                                    </div>
                                    <div className="bg-white p-5 rounded-3xl shadow-sm border border-stone-100">
                                        <div className="text-xs font-bold uppercase tracking-widest text-stone-400">Total Progress</div>
                                        <div className="text-3xl font-extrabold text-stone-800 mt-2">{totalProgressPct}%</div>
                                    </div>
                                </div>
                                <div className="w-10 shrink-0" />
                            </div>

                            <div className="flex items-center gap-2 mb-8">
                                <div className="w-10 shrink-0" />
                                <div className="flex-1 flex gap-4">
                                    <button
                                        onClick={() => setGoalsTab('morning')}
                                        className={`flex-1 py-3 rounded-xl font-bold transition-all ${goalsTab === 'morning' ? 'bg-brand-orange text-white shadow-md' : 'bg-white text-stone-400 hover:bg-stone-50'}`}
                                    >
                                        Morning
                                    </button>
                                    <button
                                        onClick={() => setGoalsTab('night')}
                                        className={`flex-1 py-3 rounded-xl font-bold transition-all ${goalsTab === 'night' ? 'bg-brand-purple text-white shadow-md' : 'bg-white text-stone-400 hover:bg-stone-50'}`}
                                    >
                                        Night
                                    </button>
                                    <button
                                        onClick={() => setGoalsTab('sadhanas')}
                                        className={`flex-1 py-3 rounded-xl font-bold transition-all ${goalsTab === 'sadhanas' ? 'bg-brand-periwinkle text-white shadow-md' : 'bg-white text-stone-400 hover:bg-stone-50'}`}
                                    >
                                        Sadhanas
                                    </button>
                                </div>
                                <div className="w-10 shrink-0" />
                            </div>

                            <div className="flex items-center gap-2">
                                <button onClick={() => shiftWeek(-1)} className="p-2 rounded-full hover:bg-white transition-all text-stone-400 hover:text-stone-600 shrink-0"><Icons.ChevronLeft /></button>
                                <div className="flex-1 bg-white px-6 py-2 rounded-3xl shadow-sm border border-stone-100 divide-y divide-stone-100">
                                    {activeGoals.map(goal => <GoalRow key={goal.key} goal={goal} />)}
                                </div>
                                <button onClick={() => shiftWeek(1)} disabled={isCurrentWeek} aria-label="Next week" className={`p-2 rounded-full transition-all shrink-0 ${isCurrentWeek ? 'text-stone-200 cursor-default' : 'text-stone-400 hover:bg-white hover:text-stone-600'}`}><Icons.ChevronRight /></button>
                            </div>
                        </div>
                    </div>
                );
            };
            // --- COMPARISON SCREEN ---
            const ComparisonScreen = () => (
                <div className="fixed inset-0 bg-stone-50 z-50 overflow-y-auto animate-fade-in">
                    <div className="max-w-6xl mx-auto px-4 pt-4 pb-24 md:px-8 md:pt-8 md:pb-36">
                        <div className="flex flex-col lg:flex-row justify-between items-center gap-4 mb-8 bg-white p-4 rounded-3xl shadow-sm border border-stone-200">
                            <h2 className="text-2xl font-bold text-stone-800 flex items-center gap-3">
                                <span className="bg-brand-mint/20 text-brand-mint p-2 rounded-xl"><Icons.Chart /></span>
                                Trends
                            </h2>
                            <div className="flex flex-wrap items-center justify-center gap-4">
                                <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
                                    {[['weeks', 'Weeks'], ['months', 'Months']].map(([value, label]) => (
                                        <button
                                            key={value}
                                            onClick={() => setTrendsView(value)}
                                            aria-pressed={trendsView === value}
                                            className={`px-4 py-2 rounded-lg font-bold transition-colors ${trendsView === value ? 'bg-white text-stone-800 shadow-sm' : 'text-stone-500 hover:text-stone-700'}`}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                                {trendsView === 'weeks' ? <div className="flex items-center gap-2">
                                    {[8, 12].map(count => (
                                        <button
                                            key={count}
                                            onClick={() => setTrendsWeekCount(count)}
                                            className={`px-4 py-2 rounded-xl font-bold border transition-colors ${trendsWeekCount === count ? 'bg-brand-mint text-white border-brand-mint' : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'}`}
                                        >
                                            {count} weeks
                                        </button>
                                    ))}
                                </div> : <div className="flex items-center gap-2">
                                    {[['6m', '6 months'], ['12m', '12 months']].map(([value, label]) => (
                                        <button
                                            key={value}
                                            onClick={() => setTrendsRange(value)}
                                            className={`px-4 py-2 rounded-xl font-bold border transition-colors ${trendsRange === value ? 'bg-brand-mint text-white border-brand-mint' : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'}`}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                    <select
                                        value={trendsYears.includes(trendsRange) ? trendsRange : ''}
                                        onChange={(e) => setTrendsRange(e.target.value)}
                                        className={`rounded-xl px-4 py-2 font-bold border outline-none ${trendsYears.includes(trendsRange) ? 'bg-brand-mint text-white border-brand-mint' : 'bg-stone-50 text-stone-600 border-stone-200'}`}
                                        aria-label="Trends year"
                                    >
                                        <option value="" disabled className="bg-white text-stone-600">Year</option>
                                        {trendsYears.map(y => <option key={y} value={y} className="bg-white text-stone-600">{y}</option>)}
                                    </select>
                                </div>}
                                <button onClick={() => setShowComparison(false)} className="bg-stone-200 hover:bg-stone-300 p-2 rounded-full transition-colors text-stone-500"><Icons.X /></button>
                            </div>
                        </div>

                        <div className="flex gap-4 mb-10">
                            <button
                                onClick={() => setTrendsTab('morning')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${trendsTab === 'morning' ? 'bg-gradient-to-r from-brand-orange to-brand-salmon text-white shadow-lg' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Morning
                            </button>
                            <button
                                onClick={() => setTrendsTab('night')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${trendsTab === 'night' ? 'bg-gradient-to-r from-brand-purple to-brand-blue text-white shadow-lg' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Night
                            </button>
                            <button
                                onClick={() => setTrendsTab('sadhanas')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${trendsTab === 'sadhanas' ? 'bg-gradient-to-r from-brand-periwinkle to-brand-purple text-white shadow-lg' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Sadhanas
                            </button>
                        </div>

                        {trendsView === 'months' && monthTrends.some(t => t.inProgress) && (
                            <p className="text-sm text-stone-500 -mt-4 mb-8 text-center">The lighter bar is this month, still in progress.</p>
                        )}
                        {trendsView === 'weeks' && (
                            <p className="text-sm text-stone-500 -mt-4 mb-8 text-center">Each bar is a week, labelled with its Sunday. The lighter bar is this week, still in progress. Each rectangle is a day, the dark line is that week’s goal, and a green check means you met it. Dashed rectangles are days marked N/A, which don’t count.</p>
                        )}

                        {trendsTab === 'morning' && (
                            <div className="space-y-8">
                                <div>
                                    <h3 className="text-sm font-extrabold text-stone-400 uppercase tracking-[0.22em] mb-5 border-b border-stone-200 pb-2">Weekly Goals</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <SimpleBarChart title="Goals Achieved" data={trendData('morningGoals')} color="bg-gradient-to-r from-brand-orange to-brand-salmon" chartMax={100} />
                                    </div>
                                </div>
                                <div>
                                    <h3 className="text-sm font-extrabold text-stone-400 uppercase tracking-[0.22em] mb-5 border-b border-stone-200 pb-2">Morning Routine</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        {habitTrendChart('Morning Ritual Completion', 'mr', 'bg-gradient-to-r from-brand-orange to-brand-salmon')}
                                        {habitTrendChart('Morning Ritual (Early)', 'mrEarly', 'bg-brand-yellow', 'mrEarly')}
                                        <SimpleBarChart title="Avg MR Completed" data={trendData('mrCompletionAvgMin')} color="bg-gradient-to-r from-brand-orange to-brand-salmon" chartMin={6 * 60} chartMax={16 * 60} valueSuffix="" valueFormatter={(v) => minutesToTimeStr(v)} />
                                        <SimpleBarChart title="Avg MR Activities" data={trendData('mrAvg')} color="bg-brand-orange" valueSuffix="%" chartMax={100} />
                                        {habitTrendChart('Workday Start Completion', 'workdayStart', 'bg-gradient-to-r from-brand-mint to-brand-teal')}
                                        {habitTrendChart('Workday Start (Early)', 'workdayEarly', 'bg-gradient-to-r from-brand-mint to-brand-teal', 'workdayStartEarly')}
                                        <SimpleBarChart title="Avg Workday Start" data={trendData('workdayAvgMin')} color="bg-gradient-to-r from-brand-mint to-brand-teal" chartMin={6 * 60} chartMax={16 * 60} valueSuffix="" valueFormatter={(v) => minutesToTimeStr(v)} />
                                    </div>
                                </div>

                                <div>
                                    <h3 className="text-sm font-extrabold text-stone-400 uppercase tracking-[0.22em] mb-5 border-b border-stone-200 pb-2">Habits</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        {habitTrendChart('Brush teeth', 'brushTeeth', 'bg-gradient-to-r from-brand-orange to-brand-salmon', 'brushTeeth')}
                                        {habitTrendChart('Face-care routine', 'faceCare', 'bg-brand-yellow', 'faceCare')}
                                        {habitTrendChart('Pregabalin & vitamins', 'pregabalinVitamins', 'bg-gradient-to-r from-brand-salmon to-brand-pink', 'pregabalinVitamins')}
                                        {habitTrendChart('Make bed & clean room', 'makeBedCleanRoom', 'bg-gradient-to-r from-brand-mint to-brand-teal', 'makeBedCleanRoom')}
                                    </div>
                                </div>
                            </div>
                        )}

                        {trendsTab === 'night' && (
                            <div className="space-y-8">
                                <div>
                                    <h3 className="text-sm font-extrabold text-stone-400 uppercase tracking-[0.22em] mb-5 border-b border-stone-200 pb-2">Weekly Goals</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <SimpleBarChart title="Goals Achieved" data={trendData('nightGoals')} color="bg-gradient-to-r from-brand-purple to-brand-blue" chartMax={100} />
                                    </div>
                                </div>
                                <div>
                                    <h3 className="text-sm font-extrabold text-stone-400 uppercase tracking-[0.22em] mb-5 border-b border-stone-200 pb-2">Shutdown Routine</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        {habitTrendChart('Shutdown Ritual Completion', 'sdr', 'bg-gradient-to-r from-purple-400 to-purple-600')}
                                        {habitTrendChart('Shutdown Ritual (Early)', 'sdrEarly', 'bg-purple-400', 'sdrEarly')}
                                        <SimpleBarChart title="Avg SDR Completed" data={trendData('sdrCompletionAvgMin')} color="bg-gradient-to-r from-purple-400 to-purple-600" chartMin={18 * 60} chartMax={28 * 60} valueSuffix="" valueFormatter={(v) => minutesToTimeStr(v)} />
                                        <SimpleBarChart title="Avg SDR Activities" data={trendData('sdrAvg')} color="bg-purple-400" valueSuffix="%" chartMax={100} />
                                        {habitTrendChart('Workday End Completion', 'workdayEnd', 'bg-gradient-to-r from-violet-400 to-violet-600')}
                                        {habitTrendChart('Workday End (Early)', 'workdayEndEarly', 'bg-gradient-to-r from-violet-400 to-violet-600', 'workdayEndEarly')}
                                        <SimpleBarChart title="Avg Workday End" data={trendData('workdayEndAvgMin')} color="bg-gradient-to-r from-violet-400 to-violet-600" chartMin={18 * 60} chartMax={28 * 60} valueSuffix="" valueFormatter={(v) => minutesToTimeStr(v)} />
                                    </div>
                                </div>

                                <div>
                                    <h3 className="text-sm font-extrabold text-stone-400 uppercase tracking-[0.22em] mb-5 border-b border-stone-200 pb-2">Habits</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        {habitTrendChart('Sleep Lights Off', 'lights', 'bg-indigo-400', 'sleepLights')}
                                        {habitTrendChart('No TV / Soundscapes', 'tv', 'bg-blue-400', 'noTv')}
                                        {habitTrendChart('No Late Snacks', 'lsib', 'bg-gradient-to-r from-cyan-400 to-cyan-600', 'noLateSnacks')}
                                        {habitTrendChart('Bedtime < Midnight', 'bedtime', 'bg-teal-400', 'bedtime')}
                                    </div>
                                </div>
                            </div>
                        )}

                        {trendsTab === 'sadhanas' && (
                            <div className="space-y-8">
                                <div>
                                    <h3 className="text-sm font-extrabold text-stone-400 uppercase tracking-[0.22em] mb-5 border-b border-stone-200 pb-2">Weekly Goals</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <SimpleBarChart title="Goals Achieved" data={trendData('sadhanasGoals')} color="bg-gradient-to-r from-brand-periwinkle to-brand-purple" chartMax={100} />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {habitTrendChart('Morning Moment', 'moment', 'bg-gradient-to-r from-brand-yellow to-brand-orange', 'moment')}
                                    {habitTrendChart('Meditation', 'meditation', 'bg-gradient-to-r from-brand-salmon to-brand-pink', 'meditation')}
                                    {habitTrendChart('Stretch / Walk', 'stretch', 'bg-gradient-to-r from-brand-mint to-brand-teal', 'stretch')}
                                    {habitTrendChart('Rooting', 'rooting', 'bg-gradient-to-r from-brand-purple to-brand-periwinkle', 'rooting')}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            );

            // --- DASHBOARD SCREEN ---
            const ReviewScreen = () => (
                <div className="fixed inset-0 bg-stone-50 z-50 overflow-y-auto animate-fade-in">
                    <div className="max-w-4xl mx-auto px-4 pt-4 pb-24 md:px-8 md:pt-8 md:pb-36">
                        {/* Header */}
                        <div className="flex justify-between items-center mb-8 bg-white p-4 rounded-3xl shadow-sm border border-stone-200">
                            <h2 className="text-2xl font-bold text-stone-800 flex items-center gap-3">
                                <span className="bg-brand-periwinkle/20 text-brand-periwinkle p-2 rounded-xl"><Icons.Calendar /></span>
                                Monthly Dashboard
                            </h2>
                            <div className="flex items-center gap-4">
                                <input
                                    type="month"
                                    value={reviewMonth}
                                    onChange={(e) => setReviewMonth(e.target.value)}
                                    className="bg-stone-50 border border-stone-200 rounded-xl px-4 py-2 font-bold text-stone-600 outline-none"
                                />
                                <button onClick={() => setShowReview(false)} className="bg-stone-200 hover:bg-stone-300 p-2 rounded-full transition-colors text-stone-500"><Icons.X /></button>
                            </div>
                        </div>

                        <div className="flex gap-4 mb-6">
                            <button
                                onClick={() => setReviewTab('morning')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${reviewTab === 'morning' ? 'bg-gradient-to-r from-brand-orange to-brand-salmon text-white shadow-lg' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Morning
                            </button>
                            <button
                                onClick={() => setReviewTab('night')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${reviewTab === 'night' ? 'bg-gradient-to-r from-brand-purple to-brand-blue text-white shadow-lg' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Night
                            </button>
                            <button
                                onClick={() => setReviewTab('sadhanas')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${reviewTab === 'sadhanas' ? 'bg-gradient-to-r from-brand-periwinkle to-brand-purple text-white shadow-lg' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Sadhanas
                            </button>
                        </div>

                        {reviewTab === 'morning' && (
                            <div className="space-y-8">
                                <div className="bg-white p-8 rounded-3xl shadow-sm border border-stone-100">
                                    <h3 className="text-lg font-bold text-stone-800 mb-6 uppercase tracking-wider text-sm">Morning Routine</h3>
                                    <StackedBar
                                        label="MR Completed"
                                        early={reviewStats.mr.early}
                                        late={reviewStats.mr.late}
                                        totalDays={reviewStats.mr.days}
                                        gradientEarly="bg-gradient-to-r from-brand-yellow to-brand-orange"
                                        gradientLate="bg-gradient-to-r from-brand-yellow/40 to-brand-orange/40"
                                    />
                                    <StackedBar
                                        label="Workday Start"
                                        early={reviewStats.workdayStart.early}
                                        late={reviewStats.workdayStart.late}
                                        totalDays={reviewStats.workdayStart.days}
                                        gradientEarly="bg-gradient-to-r from-brand-mint to-brand-teal"
                                        gradientLate="bg-gradient-to-r from-brand-mint/40 to-brand-teal/40"
                                    />
                                    <div className="mt-6 pt-4 border-t border-stone-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <div className="text-xs font-bold text-stone-400 uppercase mb-1">Avg MR Completed</div>
                                            <div className="text-3xl font-extrabold text-stone-800">{reviewStats.avgMrCompletionStr}</div>
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold text-stone-400 uppercase mb-1">Avg Workday Start</div>
                                            <div className="text-3xl font-extrabold text-stone-800">{reviewStats.avgWorkdayStr}</div>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-white p-8 rounded-3xl shadow-sm border border-stone-100">
                                    <h3 className="text-lg font-bold text-stone-800 mb-6 uppercase tracking-wider text-sm">Habits</h3>
                                    <div className="space-y-4">
                                        <ProgressBar label="Brush teeth" value={reviewStats.morningHabits.brushTeeth} max={reviewStats.totalDays} gradient="bg-gradient-to-r from-brand-orange to-brand-salmon" subLabel={`${reviewStats.morningHabits.brushTeeth}/${reviewStats.totalDays}`} />
                                        <ProgressBar label="Face-care routine" value={reviewStats.morningHabits.faceCare} max={reviewStats.totalDays} gradient="bg-brand-yellow" subLabel={`${reviewStats.morningHabits.faceCare}/${reviewStats.totalDays}`} />
                                        <ProgressBar label="Pregabalin & vitamins" value={reviewStats.morningHabits.pregabalinVitamins} max={reviewStats.totalDays} gradient="bg-gradient-to-r from-brand-salmon to-brand-pink" subLabel={`${reviewStats.morningHabits.pregabalinVitamins}/${reviewStats.totalDays}`} />
                                        <ProgressBar label="Make bed & clean room" value={reviewStats.morningHabits.makeBedCleanRoom} max={reviewStats.totalDays} gradient="bg-gradient-to-r from-brand-mint to-brand-teal" subLabel={`${reviewStats.morningHabits.makeBedCleanRoom}/${reviewStats.totalDays}`} />
                                    </div>
                                </div>
                            </div>
                        )}

                        {reviewTab === 'night' && (
                            <div className="space-y-8">
                                <div className="bg-white p-8 rounded-3xl shadow-sm border border-stone-100">
                                    <h3 className="text-lg font-bold text-stone-800 mb-6 uppercase tracking-wider text-sm">Shutdown Routine</h3>
                                    <StackedBar
                                        label="SDR Completed"
                                        early={reviewStats.sdr.early}
                                        late={reviewStats.sdr.late}
                                        totalDays={reviewStats.sdr.days}
                                        gradientEarly="bg-gradient-to-r from-purple-400 to-purple-600"
                                        gradientLate="bg-gradient-to-r from-purple-400/40 to-purple-600/40"
                                    />
                                    <StackedBar
                                        label="Workday End"
                                        early={reviewStats.workdayEnd.early}
                                        late={reviewStats.workdayEnd.late}
                                        totalDays={reviewStats.workdayEnd.days}
                                        gradientEarly="bg-gradient-to-r from-violet-400 to-violet-600"
                                        gradientLate="bg-gradient-to-r from-violet-400/40 to-violet-600/40"
                                    />
                                    <div className="mt-6 pt-4 border-t border-stone-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <div className="text-xs font-bold text-stone-400 uppercase mb-1">Avg SDR Completed</div>
                                            <div className="text-3xl font-extrabold text-stone-800">{reviewStats.avgSdrCompletionStr}</div>
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold text-stone-400 uppercase mb-1">Avg Workday End</div>
                                            <div className="text-3xl font-extrabold text-stone-800">{reviewStats.avgWorkdayEndStr}</div>
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-white p-8 rounded-3xl shadow-sm border border-stone-100">
                                    <h3 className="text-lg font-bold text-stone-800 mb-6 uppercase tracking-wider text-sm">Habits</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-2">
                                        <ProgressBar label="Lights Off" value={reviewStats.sleep.lights} max={reviewStats.totalDays} gradient="bg-gradient-to-r from-indigo-400 to-indigo-600" subLabel={`${reviewStats.sleep.lights}/${reviewStats.totalDays}`} />
                                        <ProgressBar label="No TV / Soundscapes" value={reviewStats.sleep.tv} max={reviewStats.totalDays} gradient="bg-blue-400" subLabel={`${reviewStats.sleep.tv}/${reviewStats.totalDays}`} />
                                        <ProgressBar label="No Late Snacks" value={reviewStats.sleep.lsib} max={reviewStats.totalDays} gradient="bg-gradient-to-r from-cyan-400 to-cyan-600" subLabel={`${reviewStats.sleep.lsib}/${reviewStats.totalDays}`} />
                                        <ProgressBar label="Bedtime < Midnight" value={reviewStats.sleep.bed} max={reviewStats.totalDays} gradient="bg-gradient-to-r from-teal-400 to-teal-600" subLabel={`${reviewStats.sleep.bed}/${reviewStats.totalDays}`} />
                                    </div>
                                </div>
                            </div>
                        )}

                        {reviewTab === 'sadhanas' && (
                            <div className="bg-white p-8 rounded-3xl shadow-sm border border-stone-100">
                                <h3 className="text-lg font-bold text-stone-800 mb-6 uppercase tracking-wider text-sm">Sadhanas</h3>
                                <div className="space-y-4">
                                    <ProgressBar label="Morning Moment" value={reviewStats.pb.moment} max={reviewStats.pbDays} gradient="bg-gradient-to-r from-brand-yellow to-brand-orange" subLabel={`${reviewStats.pb.moment}/${reviewStats.pbDays}`} />
                                    <ProgressBar label="Meditation" value={reviewStats.pb.meditation} max={reviewStats.pbDays} gradient="bg-gradient-to-r from-brand-salmon to-brand-pink" subLabel={`${reviewStats.pb.meditation}/${reviewStats.pbDays}`} />
                                    <ProgressBar label="Stretch / Walk" value={reviewStats.pb.stretch} max={reviewStats.pbDays} gradient="bg-gradient-to-r from-brand-mint to-brand-teal" subLabel={`${reviewStats.pb.stretch}/${reviewStats.pbDays}`} />
                                    <ProgressBar label="Rooting" value={reviewStats.pb.rooting} max={reviewStats.pbDays} gradient="bg-gradient-to-r from-brand-purple to-brand-periwinkle" subLabel={`${reviewStats.pb.rooting}/${reviewStats.pbDays}`} />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            );

            if (showComparison) return <ComparisonScreen />;
            if (showReview) return <ReviewScreen />;
            if (showWeekly) return <WeeklyScreen />;
            if (showGoals) return WeeklyGoalsScreen();

            // --- MAIN APP SCREEN ---
            return (
                <div className={`min-h-screen ${theme.bg} px-4 pt-4 pb-24 md:px-8 md:pt-8 md:pb-36 transition-colors duration-500`}>
                    <div className="max-w-4xl mx-auto">

                        {/* Header */}
                        <div className="flex flex-col md:flex-row justify-between items-center mb-8 gap-4">
                            <h1 className="text-3xl font-semibold text-stone-800 flex items-center gap-3">
                                <span className={`bg-gradient-to-r ${theme.accent} text-white p-2 rounded-lg shadow-md`}>
                                    <Icons.Activity />
                                </span>
                                Habits & Sadhanas
                            </h1>
                            <div className="flex gap-3">
                                <button onClick={() => setShowGoals(true)} className={squareIconButtonClass} aria-label="Weekly Goals" title="Weekly Goals">
                                    <Icons.Target />
                                </button>
                                <button onClick={() => setShowWeekly(true)} className={squareIconButtonClass} aria-label="Weekly Dashboard" title="Weekly Dashboard">
                                    <Icons.Week />
                                </button>
                                <button onClick={() => setShowReview(true)} className={squareIconButtonClass} aria-label="Monthly Dashboard" title="Monthly Dashboard">
                                    <Icons.Calendar />
                                </button>
                                <button onClick={() => setShowComparison(true)} className={squareIconButtonClass} aria-label="Trends" title="Trends">
                                    <Icons.Chart />
                                </button>
                                <button onClick={() => setShowRulesModal(true)} className={squareIconButtonClass} aria-label="Rules" title="Rules">
                                    <Icons.Info />
                                </button>
                                <button onClick={() => setShowExportModal(true)} className={squareIconButtonClass} aria-label="Export and Backup" title="Export and Backup">
                                    <Icons.Download />
                                </button>
                            </div>
                        </div>

                        {/* Date Navigation */}
                        <div className="bg-white rounded-2xl p-4 shadow-sm border-2 border-white/50 mb-6 flex flex-col md:flex-row items-center justify-between gap-4 glass">
                            <div className="flex items-center gap-2">
                                <button onClick={() => shiftDate(-1)} className="p-2 hover:bg-stone-100 rounded-lg"><Icons.ChevronLeft /></button>
                                <div className="flex flex-col items-center mx-4">
                                    <span className="text-xs font-bold text-stone-400 uppercase tracking-widest">Selected Date</span>
                                    <input
                                        type="date"
                                        value={selectedDate}
                                        onChange={(e) => setSelectedDate(e.target.value)}
                                        className="text-lg font-bold text-stone-800 bg-transparent outline-none cursor-pointer text-center"
                                    />
                                    <span className="text-sm font-medium text-stone-500">{displayDate}</span>
                                </div>
                                <button onClick={() => shiftDate(1)} className="p-2 hover:bg-stone-100 rounded-lg"><Icons.ChevronRight /></button>
                            </div>

                            <div className="flex items-center gap-2 bg-stone-100 p-1 rounded-xl">
                                <button
                                    onClick={() => setSelectedDate(todayStr)}
                                    className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${selectedDate === todayStr ? 'bg-white shadow-sm text-brand-orange' : 'text-stone-600 hover:bg-white/50'}`}
                                >
                                    Today
                                </button>
                                <button
                                    onClick={() => setSelectedDate(yesterdayStr)}
                                    className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${selectedDate === yesterdayStr ? 'bg-white shadow-sm text-brand-orange' : 'text-stone-600 hover:bg-white/50'}`}
                                >
                                    Yesterday
                                </button>
                            </div>
                        </div>

                        {/* Tabs */}
                        <div className="flex gap-4 mb-6">
                            <button
                                onClick={() => setActiveTab('morning')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${activeTab === 'morning' ? 'bg-gradient-to-r from-brand-orange to-brand-salmon text-white shadow-lg shadow-brand-orange/20 transform scale-[1.02]' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Morning
                            </button>
                            <button
                                onClick={() => setActiveTab('night')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${activeTab === 'night' ? 'bg-gradient-to-r from-brand-purple to-brand-blue text-white shadow-lg shadow-brand-purple/20 transform scale-[1.02]' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Night
                            </button>
                            <button
                                onClick={() => setActiveTab('sadhanas')}
                                className={`flex-1 py-4 rounded-2xl font-bold text-lg transition-all ${activeTab === 'sadhanas' ? 'bg-gradient-to-r from-brand-periwinkle to-brand-purple text-white shadow-lg shadow-brand-periwinkle/20 transform scale-[1.02]' : 'bg-white text-stone-500 hover:bg-stone-50'}`}
                            >
                                Sadhanas
                            </button>
                        </div>

                        {activeTab === 'morning' && (
                            <div className="grid md:grid-cols-2 gap-6 animate-fade-in">
                                <div className={sectionCardClass}>
                                    <h3 className="text-xl font-bold text-brand-orange mb-6 flex items-center gap-2">
                                        <Icons.Sun /> Morning Routine
                                    </h3>

                                    <div className="mb-6">
                                        <NumberInput
                                            label="Activities Count"
                                            value={currentDaily.mr.count}
                                            max={selectedDate >= MR_MAX_CHANGE_DATE ? MR_MAX_ACTIVITIES : MR_MAX_ACTIVITIES_OLD}
                                            onChange={(val) => updateDaily({ mr: { ...currentDaily.mr, count: val, maxCount: selectedDate >= MR_MAX_CHANGE_DATE ? MR_MAX_ACTIVITIES : MR_MAX_ACTIVITIES_OLD } })}
                                        />
                                    </div>
                                    <div className="space-y-3 mb-6">
                                        <div className="flex justify-between items-center mb-2">
                                            <label className="text-sm font-bold text-stone-500 uppercase">MR Completed</label>
                                            {statusBadge(getMorningRoutineStatus(currentDaily), { lateClass: 'bg-brand-orange/30 text-orange-800' })}
                                        </div>
                                        <div className="flex gap-2">
                                            <TimeInput24
                                                value={currentDaily.mr.time}
                                                disabled={currentDaily.mr.na}
                                                onChange={(val) => updateDaily({ mr: { ...currentDaily.mr, na: false, time: val } })}
                                                className={`flex-1 p-3 rounded-xl border-2 font-bold text-lg outline-none focus:border-brand-orange ${currentDaily.mr.na ? 'bg-stone-100 text-stone-400' : 'bg-white text-stone-800'}`}
                                            />
                                            <button
                                                onClick={() => updateDaily({ mr: { ...currentDaily.mr, na: !currentDaily.mr.na, time: '' } })}
                                                className={`px-4 rounded-xl font-bold border-2 transition-colors ${currentDaily.mr.na ? 'bg-stone-600 text-white border-stone-600' : 'bg-white text-stone-400 border-stone-200'}`}
                                            >
                                                N/A
                                            </button>
                                        </div>
                                    </div>


                                    <div className="mb-6">
                                        <div className="flex justify-between items-center mb-2">
                                            <label className="text-sm font-bold text-stone-500 uppercase">Workday Start</label>
                                            {statusBadge(getWorkdayStartStatus(currentDaily), { earlyClass: 'bg-brand-yellow/30 text-stone-700', lateClass: 'bg-brand-orange/30 text-orange-800' })}
                                        </div>
                                        <div className="flex gap-2">
                                            <TimeInput24
                                                value={currentDaily.workday}
                                                disabled={currentDaily.workdayStartNA}
                                                onChange={(val) => updateDaily({ workdayStartNA: false, workday: val })}
                                                className={`flex-1 p-3 rounded-xl border-2 font-bold text-lg outline-none focus:border-brand-orange ${currentDaily.workdayStartNA ? 'bg-stone-100 text-stone-400' : 'bg-white text-stone-800'}`}
                                            />
                                            <button
                                                onClick={() => updateDaily({ workdayStartNA: !currentDaily.workdayStartNA, workday: '' })}
                                                className={`px-4 rounded-xl font-bold border-2 transition-colors ${currentDaily.workdayStartNA ? 'bg-stone-600 text-white border-stone-600' : 'bg-white text-stone-400 border-stone-200'}`}
                                            >
                                                N/A
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className={sectionCardClass}>
                                    <h3 className="text-xl font-bold text-brand-salmon mb-6 flex items-center gap-2">
                                        <Icons.Activity /> Habits
                                    </h3>
                                    <div className="space-y-3">
                                        <Toggle
                                            label="Brush teeth"
                                            checked={currentDaily.morningHabits.brushTeeth}
                                            onChange={(val) => updateDaily({ morningHabits: { ...currentDaily.morningHabits, brushTeeth: val } })}
                                            activeClass="border-brand-orange"
                                        />
                                        <Toggle
                                            label="Face-care routine"
                                            checked={currentDaily.morningHabits.faceCare}
                                            onChange={(val) => updateDaily({ morningHabits: { ...currentDaily.morningHabits, faceCare: val } })}
                                            activeClass="border-brand-yellow"
                                        />
                                        <Toggle
                                            label="Pregabalin & vitamins"
                                            checked={currentDaily.morningHabits.pregabalinVitamins}
                                            onChange={(val) => updateDaily({ morningHabits: { ...currentDaily.morningHabits, pregabalinVitamins: val } })}
                                            activeClass="border-brand-pink"
                                        />
                                        <Toggle
                                            label="Make bed & clean room"
                                            checked={currentDaily.morningHabits.makeBedCleanRoom}
                                            onChange={(val) => updateDaily({ morningHabits: { ...currentDaily.morningHabits, makeBedCleanRoom: val } })}
                                            activeClass="border-brand-teal"
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {activeTab === 'night' && (
                            <div className="grid md:grid-cols-2 gap-6 animate-fade-in">
                                <div className={sectionCardClass}>
                                    <h3 className="text-xl font-bold text-brand-purple mb-6 flex items-center gap-2">
                                        <Icons.Moon /> Shutdown Routine
                                    </h3>

                                    <div className="mb-6">
                                        <NumberInput
                                            label="Activities Count"
                                            value={currentDaily.sdr.count}
                                            max={SDR_MAX_ACTIVITIES}
                                            onChange={(val) => updateDaily({ sdr: { ...currentDaily.sdr, count: val, maxCount: SDR_MAX_ACTIVITIES } })}
                                        />
                                    </div>

                                    <div className="space-y-3 mb-6">
                                        <div className="flex justify-between items-center mb-2">
                                            <label className="text-sm font-bold text-stone-500 uppercase">SDR Completed</label>
                                            {statusBadge(getShutdownRoutineStatus(currentDaily, selectedDate), { earlyLabel: '\u{1F989} Good Owl', earlyClass: 'bg-brand-periwinkle/30 text-stone-700', lateClass: 'bg-brand-blue/30 text-blue-800' })}
                                        </div>
                                        <div className="flex gap-2">
                                            <TimeInput24
                                                value={currentDaily.sdr.time}
                                                disabled={currentDaily.sdr.na}
                                                onChange={(val) => updateDaily({ sdr: { ...currentDaily.sdr, na: false, time: val } })}
                                                className={`flex-1 p-3 rounded-xl border-2 font-bold text-lg outline-none focus:border-purple-400 ${currentDaily.sdr.na ? 'bg-stone-100 text-stone-400' : 'bg-white text-stone-800'}`}
                                            />
                                            <button
                                                onClick={() => updateDaily({ sdr: { ...currentDaily.sdr, na: !currentDaily.sdr.na, time: '' } })}
                                                className={`px-4 rounded-xl font-bold border-2 transition-colors ${currentDaily.sdr.na ? 'bg-stone-600 text-white border-stone-600' : 'bg-white text-stone-400 border-stone-200'}`}
                                            >
                                                N/A
                                            </button>
                                        </div>
                                    </div>

                                    <div className="mb-6">
                                        <div className="flex justify-between items-center mb-2">
                                            <label className="text-sm font-bold text-stone-500 uppercase">Workday End</label>
                                            {statusBadge(getWorkdayEndStatus(currentDaily, selectedDate), { earlyLabel: '\u{1F989} Good Owl', earlyClass: 'bg-brand-periwinkle/30 text-stone-700', lateClass: 'bg-brand-blue/30 text-blue-800' })}
                                        </div>
                                        <div className="flex gap-2">
                                            <TimeInput24
                                                value={currentDaily.workdayEnd || ''}
                                                disabled={currentDaily.workdayEndNA}
                                                onChange={(val) => updateDaily({ workdayEndNA: false, workdayEnd: val })}
                                                className={`flex-1 p-3 rounded-xl border-2 font-bold text-lg outline-none focus:border-violet-400 ${currentDaily.workdayEndNA ? 'bg-stone-100 text-stone-400' : 'bg-white text-stone-800'}`}
                                            />
                                            <button
                                                onClick={() => updateDaily({ workdayEndNA: !currentDaily.workdayEndNA, workdayEnd: '' })}
                                                className={`px-4 rounded-xl font-bold border-2 transition-colors ${currentDaily.workdayEndNA ? 'bg-stone-600 text-white border-stone-600' : 'bg-white text-stone-400 border-stone-200'}`}
                                            >
                                                N/A
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className={sectionCardClass}>
                                    <h3 className="text-xl font-bold text-brand-blue mb-6 flex items-center gap-2">
                                        <Icons.Activity /> Habits
                                    </h3>
                                    <div className="space-y-3">
                                        <Toggle
                                            label="Sleep Lights Off"
                                            checked={currentDaily.sleep.lights}
                                            onChange={(val) => updateDaily({ sleep: { ...currentDaily.sleep, lights: val } })}
                                            activeClass="border-indigo-400"
                                        />
                                        <Toggle
                                            label="No TV / Soundscapes"
                                            checked={currentDaily.sleep.tv}
                                            onChange={(val) => updateDaily({ sleep: { ...currentDaily.sleep, tv: val } })}
                                            activeClass="border-blue-400"
                                        />
                                        <Toggle
                                            label="No Late Snacks"
                                            checked={currentDaily.sleep.noLSIB}
                                            onChange={(val) => updateDaily({ sleep: { ...currentDaily.sleep, noLSIB: val } })}
                                            activeClass="border-cyan-400"
                                        />
                                        <Toggle
                                            label="Bedtime < Midnight"
                                            checked={currentDaily.sleep.bedtime}
                                            onChange={(val) => updateDaily({ sleep: { ...currentDaily.sleep, bedtime: val } })}
                                            activeClass="border-teal-400"
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {activeTab === 'sadhanas' && (
                            <div className={`${sectionCardClass} animate-fade-in max-w-2xl mx-auto`}>
                                <h3 className="text-xl font-bold text-brand-periwinkle mb-6 flex items-center gap-2">
                                    <Icons.Sparkles /> Sadhanas
                                </h3>
                                <div className="space-y-4">
                                    <Toggle
                                        label="Morning Moment"
                                        checked={currentPB.moment}
                                        onChange={(val) => updatePB({ moment: val })}
                                        activeClass="border-brand-yellow"
                                    />
                                    <Toggle
                                        label="Meditation"
                                        checked={currentPB.meditation}
                                        onChange={(val) => updatePB({ meditation: val })}
                                        activeClass="border-brand-pink"
                                    />
                                    <Toggle
                                        label="Stretch / Walk"
                                        checked={currentPB.stretch}
                                        onChange={(val) => updatePB({ stretch: val })}
                                        activeClass="border-brand-teal"
                                    />
                                    <Toggle
                                        label="Rooting"
                                        checked={currentPB.rooting}
                                        onChange={(val) => updatePB({ rooting: val })}
                                        activeClass="border-brand-purple"
                                    />
                                </div>
                            </div>
                        )}

                        {/* RULES MODAL */}
                        <Modal isOpen={showRulesModal} onClose={() => setShowRulesModal(false)} title="Early / Late Rules">
                            <div className="space-y-5 text-stone-700">
                                <p className="text-sm text-stone-500 font-semibold leading-relaxed">
                                    A time counts as early only when it is logged before its cutoff. If no time is logged, it does not count as early or late.
                                </p>

                                <div className="space-y-3">
                                    <div className="bg-brand-orange/10 border border-brand-orange/20 rounded-2xl p-4">
                                        <div className="text-xs font-bold uppercase tracking-widest text-brand-orange mb-1">Morning Routine</div>
                                        <div className="font-bold text-stone-800">MR Completed</div>
                                        <div className="text-sm text-stone-500">Early before 09:50. Late at 09:50 or later.</div>
                                    </div>

                                    <div className="bg-brand-mint/10 border border-brand-mint/20 rounded-2xl p-4">
                                        <div className="text-xs font-bold uppercase tracking-widest text-brand-mint mb-1">Morning Routine</div>
                                        <div className="font-bold text-stone-800">Workday Start</div>
                                        <div className="text-sm text-stone-500">Early before 10:10. Late at 10:10 or later.</div>
                                    </div>

                                    <div className="bg-brand-purple/10 border border-brand-purple/20 rounded-2xl p-4">
                                        <div className="text-xs font-bold uppercase tracking-widest text-brand-purple mb-1">Shutdown Routine</div>
                                        <div className="font-bold text-stone-800">SDR Completed</div>
                                        <div className="text-sm text-stone-500">Early before 23:00. Late at 23:00 or later.</div>
                                    </div>

                                    <div className="bg-brand-blue/10 border border-brand-blue/20 rounded-2xl p-4">
                                        <div className="text-xs font-bold uppercase tracking-widest text-brand-blue mb-1">Shutdown Routine</div>
                                        <div className="font-bold text-stone-800">Workday End</div>
                                        <div className="text-sm text-stone-500">Early before 22:45. Late at 22:45 or later.</div>
                                    </div>
                                </div>

                                <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4">
                                    <div className="text-xs font-bold uppercase tracking-widest text-stone-500 mb-1">Trends Chart Ranges</div>
                                    <div className="text-sm text-stone-600">Morning charts use 06:00 to 16:00.</div>
                                    <div className="text-sm text-stone-600">Night charts use 18:00 to 04:00.</div>
                                </div>
                            </div>
                        </Modal>
                        {/* EXPORT MODAL */}
                        <Modal isOpen={showExportModal} onClose={() => setShowExportModal(false)} title="Export & Backup" maxWidth="max-w-3xl">
                            <div className="space-y-4">
                                <div>
                                    <h4 className="font-bold text-gray-700 mb-2 flex items-center gap-2"><Icons.Download /> Download Markdown Table</h4>
                                    <div className="bg-gray-50 p-3 rounded-xl space-y-3">
                                        <div className="flex items-center gap-3">
                                            <span className="text-sm font-bold text-gray-500">For Month:</span>
                                            <input type="month" value={exportMonth} onChange={(e) => setExportMonth(e.target.value)} className="bg-white border rounded-lg px-3 py-1 font-medium" />
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <button onClick={() => downloadFile(generateMarkdown('daily'), `daily_habits_${exportMonth}.md`)} className="bg-brand-orange text-white py-2 rounded-xl text-sm font-bold hover:bg-orange-600 transition-colors">Daily Habits</button>
                                            <button onClick={() => downloadFile(generateMarkdown('pb'), `sadhanas_${exportMonth}.md`)} className="bg-brand-purple text-white py-2 rounded-xl text-sm font-bold hover:bg-purple-700 transition-colors">Sadhanas</button>
                                        </div>
                                    </div>
                                </div>

                                <div className="border-t pt-4">
                                    <h4 className="font-bold text-gray-700 mb-2 flex items-center gap-2"><Icons.Target /> Cloudflare Sync</h4>
                                    <div className="bg-gray-50 p-3 rounded-xl space-y-2">
                                        <div className="text-xs font-bold text-stone-500 bg-white border border-stone-100 rounded-lg p-2">
                                            {syncStatus}
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <button disabled={isSyncing} onClick={() => loadFromCloud({ manual: true })} className="border-2 border-stone-200 text-stone-600 py-2 rounded-xl text-sm font-bold hover:bg-stone-50 disabled:opacity-40">Load Cloud</button>
                                            <button disabled={isSyncing} onClick={() => saveToCloud(getCloudPayload(), { manual: true })} className="bg-brand-mint text-white py-2 rounded-xl text-sm font-bold hover:bg-teal-500 disabled:opacity-40">Save Cloud</button>
                                        </div>
                                        <p className="text-xs text-stone-400 leading-relaxed">
                                            Syncs with sadhanas-api using the cloud key <span className="font-mono">habits</span>. Local browser backup stays on.
                                        </p>
                                    </div>
                                </div>
                                <div className="border-t pt-4">
                                    <h4 className="font-bold text-gray-700 mb-2 flex items-center gap-2"><Icons.Upload /> Full Data Backup</h4>
                                    <div className="grid grid-cols-2 gap-3">
                                        <button onClick={handleBackup} className="border-2 border-stone-200 text-stone-600 py-2 rounded-xl text-sm font-bold hover:bg-stone-50">Download Backup (.json)</button>
                                        <label className="border-2 border-stone-200 text-stone-600 py-2 rounded-xl text-sm font-bold hover:bg-stone-50 cursor-pointer text-center">
                                            Restore Backup
                                            <input type="file" className="hidden" accept=".json" onChange={handleRestore} />
                                        </label>
                                    </div>
                                </div>
                            </div>
                        </Modal>

                    </div>
                </div>
            );
        }

export default App;
















































































































