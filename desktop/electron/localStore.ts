import fs from 'fs';
import path from 'path';
import { app } from 'electron';

export class LocalStore {
  private filePath: string;

  constructor() {
    const dir = app.getPath('userData');
    this.filePath = path.join(dir, 'pingsync-settings.json');
  }

  public load(): Record<string, unknown> | null {
    try {
      if (!fs.existsSync(this.filePath)) return null;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  public save(data: unknown): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // ignore write errors
    }
  }
}
