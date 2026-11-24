import { z } from "zod";

export const watchSchema = z.object({
  name: z.string().default(""),
  path: z.string().min(1),
  kind: z.enum(["file", "folder"]).default("file"),
  pattern: z.string().default(".log$"),
  recursive: z.boolean().default(false),
  alertEnabled: z.boolean().default(true),
  excludeTrim: z.boolean().default(false),
  grepFilter: z.string().default(""),
  autoDeleteFiles: z.string().default(""),
  groupName: z.string().default(""),
  fileInfo: z.record(z.string(), z.object({ Include: z.boolean(), Trim: z.boolean(), Delete: z.boolean(), Name: z.string(), Alert: z.boolean(), GrepFilter: z.string().optional() })).default({}),
  saveGroup: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});
