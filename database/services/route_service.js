import { NotFoundError } from "../models.js";

export class RoutePlannerService {
  constructor(workerRepo, assignmentRepo, planner) {
    this._workerRepo = workerRepo;
    this._assignmentRepo = assignmentRepo;
    this._planner = planner;
  }

  async planWorkerRoute(workerId, { includeCompleted = false, startTag = null } = {}) {
    const worker = await this._workerRepo.getById(workerId);
    if (!worker) {
      throw new NotFoundError(`Worker ${workerId} not found`);
    }

    const assignments = await this._assignmentRepo.listAll({ workerId });
    const cleanedStart = startTag ? String(startTag).trim() : null;
    return this._planner.planRoute({
      workerId: worker.id,
      workerCode: worker.code,
      blockCode: worker.block_code,
      assignments,
      includeCompleted,
      startTag: cleanedStart,
    });
  }
}
