import type {UserProfile} from "../types/auth";
import type {IVenue} from "../models/venues";
import type {IQueueDoc} from "../models/queues";

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
      venue?: IVenue;
      queue?: IQueueDoc;
    }
  }
}

export {};
