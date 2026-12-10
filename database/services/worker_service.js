import { NotFoundError, ValidationError } from "../models.js";

export class WorkerService {
  constructor(workerRepo) {
    this._workerRepo = workerRepo;
  }

  async listWorkers(blockCode = null) {
    const cleanedBlock = blockCode ? String(blockCode).trim().toUpperCase() : null;
    return this._workerRepo.listAll(cleanedBlock);
  }

  async getWorker(workerId) {
    const worker = await this._workerRepo.getById(workerId);
    if (!worker) {
      throw new NotFoundError(`Worker ${workerId} not found`);
    }
    return worker;
  }

  async renameWorker(workerId, name) {
    const cleaned = String(name || "").trim();
    if (!cleaned || cleaned.length > 64) {
      throw new ValidationError("Worker name must be between 1 and 64 characters.");
    }
    return this._workerRepo.updateName(workerId, cleaned);
  }
}
