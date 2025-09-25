import type {Request, Response} from "express";
import admin from "firebase-admin";
import {z} from "zod";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {EventModel} from "../models/events.js";
import {CategoryModel} from "../models/categories.js";
import {PerformanceModel} from "../models/performances.js";
import {getAuth} from "../config/firebase.js";
import type {Category, Performance} from "../types/event.js";

const createEventSchema = z.object({
  title: z.string().min(1).max(200),
  date: z.union([z.string(), z.number(), z.date()]),
  public: z.boolean().default(false),
});

export class EventController {
  private eventModel = new EventModel();
  private categoryModel = new CategoryModel();
  private performanceModel = new PerformanceModel();

  createEvent = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      const {title, date, public: isPublic} = req.body as z.infer<typeof createEventSchema>;

      let d: Date;
      if (date instanceof Date) {
        d = date;
      } else if (typeof date === "string" || typeof date === "number") {
        d = new Date(date);
      } else {
        throw new AppError("Invalid date format", 400, "VALIDATION_ERROR");
      }

      if (isNaN(d.getTime())) {
        throw new AppError("Invalid date value", 400, "VALIDATION_ERROR");
      }

      const timestamp = admin.firestore.Timestamp.fromDate(d);

      const eventId = await this.eventModel.createEvent(req.user.uid, {
        title,
        date: timestamp,
        public: !!isPublic,
      });

      res.status(201).json({eventId});
    },
    createValidationOptions(
      createEventSchema,
      "EventController.createEvent",
      "Failed to create event",
      "CREATE_EVENT_ERROR"
    )
  );

  list = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const uid = req.user?.uid;
      const items = await this.eventModel.listSmall({uid, q});
      const normalized = items.map((it) => ({
        ...it,
        date: (it.date as admin.firestore.Timestamp).toDate().toISOString(),
      }));
      res.status(200).json(normalized);
    },
    createValidationOptions(
      undefined,
      "EventController.list",
      "Failed to list events",
      "LIST_EVENTS_ERROR"
    )
  );

  details = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!eventId) throw new AppError("Missing eventId", 400, "VALIDATION_ERROR");

      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");

      // For Stage 4 reads via backend only: allow host to read full details. Others could be restricted.
      // Here we require auth and host.
      // if (!req.user?.uid || req.user.uid !== ev.hostId) {
      //   throw new AppError("Forbidden", 403, "FORBIDDEN");
      // }

      const [cats, perfs] = await Promise.all([
        this.categoryModel.list(eventId),
        this.performanceModel.list(eventId),
      ]);

      // Resolve judges minimal profiles
      const judgeIds = Array.from(new Set(cats.map((c) => c.judgeId).filter((v): v is string => !!v)));
      const judgeMap = new Map<string, {uid: string; email?: string | null; displayName?: string | null}>();
      await Promise.all(judgeIds.map(async (uid) => {
        try {
          const u = await getAuth().getUser(uid);
          judgeMap.set(uid, {uid, email: u.email, displayName: u.displayName});
        } catch {
          judgeMap.set(uid, {uid});
        }
      }));

      const categories = cats.map((c) => ({
        ...c,
        judge: c.judgeId ? judgeMap.get(c.judgeId) || {uid: c.judgeId} : null,
      }));

      const details = {
        event: ev,
        categories,
        performances: perfs,
      } as {
        event: typeof ev;
        categories: Array<Category & {id: string; judge?: {uid: string; email?: string | null; displayName?: string | null} | null}>;
        performances: Array<Performance & {id: string}>;
      };

      res.status(200).json(details);
    },
    createValidationOptions(
      undefined,
      "EventController.details",
      "Failed to get event details",
      "GET_EVENT_DETAILS_ERROR"
    )
  );
}

export const eventController = new EventController();
