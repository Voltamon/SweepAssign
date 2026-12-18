export const BLOCK_WORKER_COUNTS = Object.freeze({
    CA: 5,
    TP: 5,
    JL: 5,
    LM: 5,
    HP: 4,
    GM: 4,
    PR: 4,
    DN: 4,
    SM: 4,
    KR: 4,
    RT: 4,
    VL: 4,
    BK: 3,
    WK: 3,
    NP: 3,
    FR: 3,
    SV: 4,
});

export const VALID_WORKER_CODES = new Set(
    Object.entries(BLOCK_WORKER_COUNTS).flatMap(([blockCode, count]) =>
        Array.from(
            { length: count },
            (_, idx) => `${blockCode.toLowerCase()}-w${idx + 1}`,
        ),
    ),
);

export function normalizePathname(pathname) {
    const raw =
        String(pathname || "/")
            .trim()
            .split(/[?#]/)[0] || "/";
    const collapsed = raw.replace(/\/+/g, "/");
    if (collapsed.length > 1 && collapsed.endsWith("/")) {
        return collapsed.slice(0, -1).toLowerCase();
    }
    return collapsed.toLowerCase();
}

export function parseAppRoute(pathname) {
    const normalized = normalizePathname(pathname);
    if (normalized === "/") {
        return { kind: "root", pathname: "/", workerCode: null };
    }
    if (normalized === "/chairperson") {
        return {
            kind: "chairperson",
            pathname: "/chairperson",
            workerCode: null,
        };
    }
    if (normalized === "/supervisor") {
        return {
            kind: "supervisor",
            pathname: "/supervisor",
            workerCode: null,
            wardNumber: null,
        };
    }
    if (normalized.startsWith("/supervisor/")) {
        const rest = normalized.slice("/supervisor/".length);
        if (/^[1-5]$/.test(rest)) {
            return {
                kind: "supervisor",
                pathname: `/supervisor/${rest}`,
                workerCode: null,
                wardNumber: Number(rest),
            };
        }
    }
    if (normalized === "/worker") {
        return { kind: "worker-index", pathname: "/worker", workerCode: null };
    }
    if (normalized.startsWith("/worker/")) {
        const rest = normalized.slice("/worker/".length);
        if (VALID_WORKER_CODES.has(rest)) {
            return {
                kind: "worker",
                pathname: `/worker/${rest}`,
                workerCode: rest,
            };
        }
    }
    return { kind: "unknown", pathname: normalized, workerCode: null };
}

export function getDefaultRouteForUser(user) {
    if (!user) return "/";
    if (user.role === "chairperson") return "/chairperson";
    if (user.role === "supervisor") {
        const m = String(user.ward_id || "").match(/^ward-([1-5])$/);
        return m ? `/supervisor/${m[1]}` : "/supervisor";
    }
    const username = String(user.username || "")
        .trim()
        .toLowerCase();
    if (user.role === "worker" && VALID_WORKER_CODES.has(username)) {
        return `/worker/${username}`;
    }
    return "/";
}

export function canUserAccessRoute(user, route) {
    if (!user || !route) return false;
    if (route.kind === "chairperson") {
        return user.role === "chairperson";
    }
    if (route.kind === "supervisor") {
        if (user.role !== "supervisor") return false;
        if (route.wardNumber != null) {
            return user.ward_id === `ward-${route.wardNumber}`;
        }
        return true;
    }
    const username = String(user.username || "")
        .trim()
        .toLowerCase();
    if (route.kind === "worker") {
        return user.role === "worker" && username === route.workerCode;
    }
    if (route.kind === "worker-index") {
        return user.role === "worker" && VALID_WORKER_CODES.has(username);
    }
    if (route.kind === "root") {
        return true;
    }
    return false;
}
