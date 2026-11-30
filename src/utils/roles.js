const RANK = { public: 0, kiosk: 1, screen: 2, operator: 3, admin: 4 }

export const hasRole = (role, needed) => (RANK[role] ?? 0) >= RANK[needed]
