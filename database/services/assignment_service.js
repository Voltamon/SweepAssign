import { VALID_STATUSES, VALID_WASTE_TYPES } from "../config.js";
import { ForbiddenError, NotFoundError, ValidationError } from "../models.js";

export class AssignmentService {
  constructor(assignmentRepo, workerRepo) {
    this._assignmentRepo = assignmentRepo;
    this._workerRepo = workerRepo;
  }

  static _validateStatus(status) {
    const cleaned = String(status || "assigned").trim();
    if (!VALID_STATUSES.includes(cleaned)) {
      throw new ValidationError(
        `Invalid status '${cleaned}'. Must be one of: ${VALID_STATUSES.join(", ")}.`
      );
    }
    return cleaned;
  }

  static _validateWasteType(wasteType) {
    if (wasteType === null || wasteType === undefined) {
      return null;
    }
    const cleaned = String(wasteType).trim().toLowerCase();
    if (!VALID_WASTE_TYPES.includes(cleaned)) {
      throw new ValidationError(
        `Invalid wasteType '${cleaned}'. Must be one of: ${VALID_WASTE_TYPES.join(", ")}.`
      );
    }
    return cleaned;
  }

  async listAssignments({ workerId = null, blockCode = null } = {}) {
    const cleanedBlock = blockCode ? String(blockCode).trim().toUpperCase() : null;
    return this._assignmentRepo.listAll({
      workerId,
      blockCode: cleanedBlock,
    });
  }

  async upsertAssignment({
    tag,
    blockCode,
    workerId,
    osmId = "",
    status = "assigned",
    notes = "",
    wasteType = null,
  }) {
    const cleanedTag = String(tag || "").trim();
    if (!cleanedTag) {
      throw new ValidationError("Building tag is required.");
    }

    let cleanedBlock = String(blockCode || "").trim().toUpperCase();
    if (!cleanedBlock) {
      cleanedBlock = cleanedTag.split(" - ")[0].trim().toUpperCase();
    }
    if (!cleanedBlock) {
      throw new ValidationError("Block code is required.");
    }

    if (!(await this._workerRepo.getById(workerId))) {
      throw new NotFoundError(`Worker ${workerId} not found`);
    }

    const validStatus = AssignmentService._validateStatus(status);
    const validWaste = AssignmentService._validateWasteType(wasteType);
    const cleanedNotes = String(notes || "").trim().slice(0, 500);

    return this._assignmentRepo.upsertSingle({
      tag: cleanedTag,
      blockCode: cleanedBlock,
      osmId: String(osmId || "").trim(),
      workerId,
      status: validStatus,
      notes: cleanedNotes,
      wasteType: validWaste,
    });
  }

  async updateOwnProgress({
    workerId,
    tag,
    status = null,
    notes = null,
    wasteType = null,
  }) {
    const cleanedTag = String(tag || "").trim();
    if (!cleanedTag) {
      throw new ValidationError("Building tag is required.");
    }

    const existing = await this._assignmentRepo.getByTag(cleanedTag);
    if (!existing || existing.worker_id !== workerId) {
      throw new ForbiddenError("You can only update buildings currently assigned to you.");
    }

    const validStatus =
      status === null || status === undefined
        ? existing.status
        : AssignmentService._validateStatus(status);
    const validWaste = AssignmentService._validateWasteType(wasteType);
    const cleanedNotes =
      notes === null || notes === undefined
        ? existing.notes
        : String(notes || "").trim().slice(0, 500);

    return this._assignmentRepo.updateProgress(
      cleanedTag,
      validStatus,
      cleanedNotes,
      validWaste
    );
  }

  async batchAssign({ items, workerId, status = "assigned", overwrite = false }) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new ValidationError("At least one building inside the fence is required.");
    }

    if (!(await this._workerRepo.getById(workerId))) {
      throw new NotFoundError(`Worker ${workerId} not found`);
    }

    const validStatus = AssignmentService._validateStatus(status);
    const normalized = items.map((raw) => {
      const tag = String(raw?.tag ?? "").trim();
      if (!tag) {
        throw new ValidationError("Every item in batch assignment must have a tag.");
      }
      const block = String(
        raw?.block_code || raw?.block || tag.split(" - ")[0]
      )
        .trim()
        .toUpperCase();
      return {
        tag,
        block_code: block,
        osm_id: String(raw?.osm_id || raw?.osmId || "").trim(),
      };
    });

    return this._assignmentRepo.batchAssign(
      normalized,
      workerId,
      validStatus,
      Boolean(overwrite)
    );
  }

  async batchUnassign(tags) {
    const cleaned = (tags || [])
      .map((t) => String(t).trim())
      .filter(Boolean);
    if (!cleaned.length) {
      throw new ValidationError("At least one building tag is required to unassign.");
    }
    return this._assignmentRepo.batchUnassign(cleaned);
  }

  async deleteAssignment(tag) {
    const cleanedTag = String(tag || "").trim();
    if (!cleanedTag) {
      throw new ValidationError("Building tag is required.");
    }
    const deleted = await this._assignmentRepo.deleteByTag(cleanedTag);
    if (!deleted) {
      throw new NotFoundError(`No assignment found for building '${cleanedTag}'.`);
    }
  }
}
