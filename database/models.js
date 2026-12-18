export class DomainError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
  }
}

export class ValidationError extends DomainError {
  constructor(message) {
    super(message, 400);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message) {
    super(message, 401);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message) {
    super(message, 403);
  }
}

export class NotFoundError extends DomainError {
  constructor(message) {
    super(message, 404);
  }
}

export class CapacityExceededError extends DomainError {
  constructor(message) {
    super(message, 409);
  }
}

export class BlockMismatchError extends DomainError {
  constructor(message) {
    super(message, 400);
  }
}

export function createUser({
  id,
  username,
  displayName,
  role,
  wardId = null,
  workerId = null,
  workerCode = null,
  blockCode = null,
  isActive = true,
  contactNo = "",
  avatarUrl = "",
  email = "",
  hasGoogle = false,
  createdAt = "",
}) {
  return {
    id,
    username,
    display_name: displayName,
    role,
    ward_id: wardId,
    worker_id: workerId,
    worker_code: workerCode,
    block_code: blockCode,
    is_active: Boolean(isActive),
    contact_no: contactNo,
    avatar_url: avatarUrl,
    email,
    has_google: Boolean(hasGoogle),
    created_at: createdAt,
  };
}

export function createWorkerAccount({
  id,
  username,
  displayName,
  workerId,
  workerCode,
  workerName,
  blockCode,
  workerColor,
  isActive,
  assignedCount = 0,
  inProgressCount = 0,
  completedCount = 0,
  contactNo = "",
  avatarUrl = "",
  email = "",
  hasGoogle = false,
  createdAt = "",
}) {
  return {
    id,
    username,
    display_name: displayName,
    worker_id: workerId,
    worker_code: workerCode,
    worker_name: workerName,
    block_code: blockCode,
    worker_color: workerColor,
    is_active: Boolean(isActive),
    assigned_count: assignedCount,
    in_progress_count: inProgressCount,
    completed_count: completedCount,
    contact_no: contactNo,
    avatar_url: avatarUrl,
    email,
    has_google: Boolean(hasGoogle),
    created_at: createdAt,
  };
}

export function createWorker({
  id,
  code,
  name,
  blockCode,
  maxBuildings,
  color,
  assignedCount = 0,
  contactNo = "",
  avatarUrl = "",
  createdAt = "",
}) {
  return {
    id,
    code,
    name,
    block_code: blockCode,
    max_buildings: maxBuildings,
    color,
    assigned_count: assignedCount,
    contact_no: contactNo,
    avatar_url: avatarUrl,
    created_at: createdAt,
    remaining: Math.max(0, maxBuildings - assignedCount),
  };
}

export function createAssignment({
  tag,
  blockCode,
  osmId,
  workerId,
  workerCode,
  workerName,
  workerColor,
  status,
  notes,
  assignedAt,
  updatedAt,
  wasteType = "none",
}) {
  return {
    tag,
    block_code: blockCode,
    osm_id: osmId,
    worker_id: workerId,
    worker_code: workerCode,
    worker_name: workerName,
    worker_color: workerColor,
    status,
    notes,
    assigned_at: assignedAt,
    updated_at: updatedAt,
    waste_type: wasteType,
  };
}

export function createBatchAssignResult({
  workerId,
  assignedCount,
  skippedCount,
  workerTotal,
  workerRemaining,
}) {
  return {
    worker_id: workerId,
    assigned_count: assignedCount,
    skipped_count: skippedCount,
    worker_total: workerTotal,
    worker_remaining: workerRemaining,
  };
}

export function createPlannedRoute({
  workerId,
  workerCode,
  blockCode,
  stopCount,
  totalDistanceMeters,
  estimatedMinutes,
  includeCompleted,
  orderedTags,
  roadGeojson,
  spursGeojson,
  stopsGeojson,
}) {
  return {
    workerId,
    workerCode,
    blockCode,
    stopCount,
    totalDistanceMeters,
    estimatedMinutes,
    includeCompleted,
    orderedTags,
    roadGeojson,
    spursGeojson,
    stopsGeojson,
  };
}
