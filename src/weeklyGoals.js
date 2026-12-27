// Sunday that starts the week of a 'YYYY-MM-DD' date, in local time.
// (new Date('YYYY-MM-DD') would be UTC midnight, i.e. the day before in Bogota.)
export const getSundayDate = (dateString) => {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() - date.getDay());
    return date;
};

// Goals to start a week with: those of the most recent earlier week that has any.
export const getGoalsToCarryOver = (weeklyGoals, weekKey) => {
    const sourceKey = Object.keys(weeklyGoals)
        .filter(key => key < weekKey && Object.values(weeklyGoals[key] || {}).some(v => Number(v) > 0))
        .sort()
        .pop();
    return sourceKey ? { ...weeklyGoals[sourceKey] } : {};
};

// Fill in a week that has never been set. A week with saved goals is left as is.
export const prefillWeek = (weeklyGoals, weekKey) => {
    if (weeklyGoals[weekKey]) return weeklyGoals;
    const goals = getGoalsToCarryOver(weeklyGoals, weekKey);
    return Object.keys(goals).length ? { ...weeklyGoals, [weekKey]: goals } : weeklyGoals;
};
