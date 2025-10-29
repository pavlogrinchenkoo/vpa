import {Router} from "express";
import {eventController} from "../controllers/event.controller.js";
import {categoryController} from "../controllers/category.controller.js";
import {performanceController} from "../controllers/performance.controller.js";
import {scoreController} from "../controllers/score.controller.js";
import {samplesController} from "../controllers/samples.controller.js";
import {audioController} from "../controllers/audio.controller.js";
import {videoController} from "../controllers/video.controller.js";
import {resultsController} from "../controllers/results.controller.js";
import {blocksController} from "../controllers/blocks.controller.js";
import {authenticateBearer, optionalAuth} from "../middleware/auth.js";
import {participantController} from "../controllers/participant.controller.js";
import {participantAccess} from "../middleware/participantAccess.js";

const router = Router();

/**
 * @swagger
 * /events:
 *   get:
 *     summary: List events (own + public)
 *     description: Returns a small model list of events that are public or belong to the current user.
 *     tags: [Events]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Optional search query by title (contains)
 *     responses:
 *       200:
 *         description: Events list
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/EventListResponse'
 *       500:
 *         description: Internal server error
 */
router.get("/", authenticateBearer, eventController.list);

/**
 * @swagger
 * /events:
 *   post:
 *     summary: Create a new event
 *     description: Creates an event with the authenticated user as host
 *     tags: [Events]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateEventRequest'
 *     responses:
 *       201:
 *         description: Event created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 eventId:
 *                   type: string
 *                   description: Created event ID
 *       400:
 *         description: Validation error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
*/
router.post("/", authenticateBearer, eventController.createEvent);

/**
 * @swagger
 * /events/{eventId}:
 *   get:
 *     summary: Get event details (host-only)
 *     description: Returns base event, categories (with judge info), and performances. Host-only.
 *     tags: [Events]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Event details
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/EventDetails'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Event not found
 *       500:
 *         description: Internal server error
 */
router.get("/:eventId", authenticateBearer, eventController.details);

/**
 * @swagger
 * /events/{eventId}:
 *   patch:
 *     summary: Partially update event (host-only)
 *     description: "Updates one or more of: title, date, public"
 *     tags: [Events]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               date:
 *                 oneOf:
 *                   - type: string
 *                   - type: number
 *                   - type: string
 *                     format: date-time
 *               public:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Event updated
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Event not found
 *       500:
 *         description: Internal server error
 */
router.patch("/:eventId", authenticateBearer, eventController.patchEvent);

/**
 * @swagger
 * /events/{eventId}:
 *   delete:
 *     summary: Delete event (host-only)
 *     description: Deletes the event, all categories, all performances with their scores, and all Storage files under events/{eventId}/.
 *     tags: [Events]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Deleted
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SuccessResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Event not found
 *       500:
 *         description: Internal server error
 */
router.delete("/:eventId", authenticateBearer, eventController.deleteEvent);

/**
 * @swagger
 * /events/{eventId}/categories:
 *   post:
 *     summary: Create or update a category (upsert)
 *     description: Host-only. Creates a new category when categoryId is omitted, or updates existing when provided.
 *     tags: [Events, Categories]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *         description: Event ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpsertCategoryRequest'
 *     responses:
 *       201:
 *         description: Category created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Category'
 *       200:
 *         description: Category updated
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Category'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Category not found (for update)
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/categories", authenticateBearer, categoryController.upsert);

/**
 * @swagger
 * /events/{eventId}/categories:
 *   delete:
 *     summary: Delete a category
 *     description: Host-only. Deletes a category by ID.
 *     tags: [Events, Categories]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *         description: Event ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/DeleteCategoryRequest'
 *     responses:
 *       200:
 *         description: Category deleted
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SuccessResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Category not found
 *       500:
 *         description: Internal server error
 */
router.delete("/:eventId/categories", authenticateBearer, categoryController.delete);

/**
 * @swagger
 * /events/{eventId}/categories:
 *   get:
 *     summary: List categories (host-only)
 *     tags: [Events, Categories]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Categories list
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/CategoriesListResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Event not found
 */
router.get("/:eventId/categories", authenticateBearer, categoryController.list);

/**
 * @swagger
 * /events/{eventId}/blocks:
 *   get:
 *     summary: List blocks (host-only)
 *     tags: [Events, Blocks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Blocks list
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/BlocksListResponse'
 */
router.get("/:eventId/blocks", authenticateBearer, blocksController.list);

/**
 * @swagger
 * /events/{eventId}/blocks:
 *   post:
 *     summary: Create a block
 *     tags: [Events, Blocks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, key]
 *             properties:
 *               name:
 *                 type: string
 *               key:
 *                 type: string
 *               order:
 *                 type: integer
 *               color:
 *                 type: string
 *     responses:
 *       201:
 *         description: Block created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Block'
 */
router.post("/:eventId/blocks", authenticateBearer, blocksController.create);

/**
 * @swagger
 * /events/{eventId}/blocks:
 *   patch:
 *     summary: Update a block
 *     tags: [Events, Blocks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [blockId]
 *             properties:
 *               blockId:
 *                 type: string
 *               name:
 *                 type: string
 *               key:
 *                 type: string
 *               order:
 *                 type: integer
 *               color:
 *                 type: string
 *     responses:
 *       200:
 *         description: Block updated
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Block'
 */
router.patch("/:eventId/blocks", authenticateBearer, blocksController.update);

/**
 * @swagger
 * /events/{eventId}/blocks:
 *   delete:
 *     summary: Delete a block
 *     tags: [Events, Blocks]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [blockId]
 *             properties:
 *               blockId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Block deleted
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SuccessResponse'
 */
router.delete("/:eventId/blocks", authenticateBearer, blocksController.delete);

/**
 * @swagger
 * /events/{eventId}/performances:
 *   post:
 *     summary: Add performance
 *     description: Host-only. Creates a new performance with Pending status. Password will be hashed.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *         description: Event ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AddPerformanceRequest'
 *     responses:
 *       201:
 *         description: Performance created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Performance'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances", authenticateBearer, performanceController.add);

/**
 * @swagger
 * /events/{eventId}/performances:
 *   get:
 *     summary: List performances (host-only)
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: ["Pending", "In Progress", "Evaluated"]
 *         description: Optional status filter
 *     responses:
 *       200:
 *         description: Performances list
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/PerformancesListResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 */
router.get("/:eventId/performances", authenticateBearer, performanceController.list);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}:
 *   patch:
 *     summary: Update performance (name/video fields)
 *     description: Host-only. Does not change status.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdatePerformanceRequest'
 *     responses:
 *       200:
 *         description: Performance updated
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Performance'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       500:
 *         description: Internal server error
 */
router.patch("/:eventId/performances/:performanceId", authenticateBearer, performanceController.update);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}:
 *   delete:
 *     summary: Delete performance
 *     description: Host-only. Deletes a performance and its scores.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Performance deleted
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SuccessResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       500:
 *         description: Internal server error
 */
router.delete("/:eventId/performances/:performanceId", authenticateBearer, performanceController.delete);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/start:
 *   post:
 *     summary: Start evaluation (Pending -> In Progress)
 *     description: Host-only. Sets startedAt.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Performance started
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Performance'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       409:
 *         description: Invalid status
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances/:performanceId/start", authenticateBearer, performanceController.start);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/end-evaluation:
 *   post:
 *     summary: End performance evaluation (stop scoring; keep audio commenting)
 *     description: Host-only. Sets scoringEnabled=false while keeping status "In Progress" so judges can continue audio comments.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Performance evaluation ended (scoring disabled)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Performance'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       409:
 *         description: Invalid status
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances/:performanceId/end-evaluation", authenticateBearer, performanceController.endEvaluation);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/end:
 *   post:
 *     summary: Exit performance (finalize evaluation)
 *     description: Host-only. Sets status=Evaluated, evaluatedAt, and triggers results recompute. Optional `?force=true` bypasses missing scores check.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: force
 *         required: false
 *         schema:
 *           type: boolean
 *         description: "Optional. If true, bypasses the missing category scores check. Default: false"
 *     responses:
 *       200:
 *         description: Performance ended
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Performance'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       409:
 *         description: Invalid status
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances/:performanceId/end", authenticateBearer, performanceController.end);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/release:
 *   post:
 *     summary: Release results for performance
 *     description: Host-only. Sets released=true on the performance.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Performance released
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Performance'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances/:performanceId/release", authenticateBearer, performanceController.release);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/unrelease:
 *   post:
 *     summary: Unrelease results for performance
 *     description: Host-only. Sets released=false on the performance (mirror of release).
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Performance un-released
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Performance'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances/:performanceId/unrelease", authenticateBearer, performanceController.unrelease);

/**
 * @swagger
 * /events/{eventId}/recompute-results:
 *   post:
 *     summary: Recompute all results and leaderboard for the event (host-only)
 *     tags: [Events, Results]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Recomputed counts
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 recomputed:
 *                   type: integer
 *                   description: Number of performances reprocessed
 *                 leaderboard:
 *                   type: integer
 *                   description: Number of leaderboard entries updated
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 */
router.post("/:eventId/recompute-results", authenticateBearer, resultsController.recomputeEventResults);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/samples:
 *   post:
 *     summary: Ingest slider samples for a performance (judge-only)
 *     description: "Accepts single, array, or {samples:[...]} of time-series (t,v) pairs and stores them in Firestore under samples/{judgeUid}/chunks."
 *     tags: [Events, Samples]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             oneOf:
 *               - type: object
 *                 properties:
 *                   samples:
 *                     type: array
 *                     items:
 *                       type: object
 *                       properties:
 *                         t:
 *                           type: number
 *                         v:
 *                           type: number
 *                           minimum: 0
 *                           maximum: 100
 *               - type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     t:
 *                       type: number
 *                     v:
 *                       type: number
 *                       minimum: 0
 *                       maximum: 100
 *               - type: object
 *                 properties:
 *                   t:
 *                     type: number
 *                   v:
 *                     type: number
 *                     minimum: 0
 *                     maximum: 100
 *     responses:
 *       201:
 *         description: Samples ingested
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 count:
 *                   type: integer
 *                 id:
 *                   type: string
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not an assigned judge for this event or invalid status
 *       404:
 *         description: Event or performance not found
 */
router.post("/:eventId/performances/:performanceId/samples", authenticateBearer, samplesController.post);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/samples/stream:
 *   get:
 *     summary: Stream aggregated samples and judge statuses (host-only via SSE token)
 *     description: SSE endpoint. Requires short-lived query token (?access=) issued by POST /events/{eventId}/sse-token.
 *     tags: [Events, Samples]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: access
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: text/event-stream
 *       401:
 *         description: Invalid or missing token
 *       403:
 *         description: Host only or invalid audience
 *       404:
 *         description: Event or performance not found
 */
router.get("/:eventId/performances/:performanceId/samples/stream", samplesController.streamForHost);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/judge-status:
 *   post:
 *     summary: Update judge realtime status for a performance (judge-only)
 *     tags: [Events, Samples]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [evaluating, micEnabled]
 *             properties:
 *               evaluating:
 *                 type: boolean
 *               micEnabled:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Updated
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not an assigned judge or invalid status
 *       404:
 *         description: Not found
 */
router.post("/:eventId/performances/:performanceId/judge-status", authenticateBearer, samplesController.postJudgeStatus);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/judge-ping:
 *   post:
 *     summary: Judge sends a ping notification to host (In Progress only)
 *     tags: [Events]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Ping created
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not an assigned judge
 *       404:
 *         description: Event or performance not found
 */
router.post("/:eventId/performances/:performanceId/judge-ping", authenticateBearer, samplesController.postJudgePing);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/samples:
 *   get:
 *     summary: Get aggregated samples per category (host-only)
 *     description: Returns per-second time series of slider samples grouped by assigned categories (judges). Host-only.
 *     tags: [Events, Samples]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Aggregated samples
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 startedAtMs:
 *                   type: integer
 *                   nullable: true
 *                 serverNowMs:
 *                   type: integer
 *                 series:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       categoryId:
 *                         type: string
 *                       label:
 *                         type: string
 *                       color:
 *                         type: string
 *                       points:
 *                         type: array
 *                         items:
 *                           type: object
 *                           properties:
 *                             t:
 *                               type: integer
 *                             v:
 *                               type: number
 *                               minimum: 0
 *                               maximum: 100
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Event or performance not found
 */
router.get("/:eventId/performances/:performanceId/samples", authenticateBearer, samplesController.getForHost);

/**
 * @swagger
 * /events/{eventId}/results/{performanceId}:
 *   get:
 *     summary: Get materialized result for a performance
 *     description: Host-only unrestricted. Participants can read only if performance is released.
 *     tags: [Events, Results]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Result document
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/PerformanceResultDoc'
 *       403:
 *         description: Not released (for non-host)
 *       404:
 *         description: Not found
 */
router.get("/:eventId/results/:performanceId", optionalAuth, resultsController.getPerformanceResult);

/**
 * @swagger
 * /events/{eventId}/verify-group-code:
 *   post:
 *     summary: Verify group code and issue short-lived participant token
 *     description: Returns performanceId and a short-lived token for accessing the participant package. No Firestore reads on client.
 *     tags: [Events, Participant]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code]
 *             properties:
 *               code:
 *                 type: string
 *     responses:
 *       200:
 *         description: Verified
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 performanceId:
 *                   type: string
 *                 token:
 *                   type: string
 *                 released:
 *                   type: boolean
 *                 status:
 *                   type: string
 *                   enum: ["Pending", "In Progress", "Evaluated"]
 *       401:
 *         description: invalid_code
 *       404:
 *         description: Event not found
 */
router.post("/:eventId/verify-group-code", participantController.verifyGroupCode);

/**
 * @swagger
 * /events/{eventId}/participant/{performanceId}/summary:
 *   get:
 *     summary: Participant Results Summary
 *     description: "Requires group access token. Provide token in Authorization: Bearer <token> or as ?access=."
 *     tags: [Events, Participant]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Summary payload
 *       401:
 *         description: expired_token
 *       403:
 *         description: not_evaluated | not_released
 *       404:
 *         description: Event or performance not found
 */
router.get("/:eventId/participant/:performanceId/summary", participantAccess, participantController.getSummary);

/**
 * @swagger
 * /events/{eventId}/participant/{performanceId}/timeline:
 *   get:
 *     summary: Participant Timeline (video/audio/samples sync info)
 *     description: "Requires group access token. Provides startedAt, durationMs, optional video info, judge audio meta (audioUrl, offsetMs, durationSec) and downsampled slider samples."
 *     tags: [Events, Participant]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Timeline payload
 *       401:
 *         description: expired_token
 *       403:
 *         description: not_evaluated | not_released
 *       404:
 *         description: Event or performance not found
 */
router.get("/:eventId/participant/:performanceId/timeline", participantAccess, participantController.getTimeline);

// Participant access: verify group code and fetch results/timeline with short-lived token
router.post("/:eventId/verify-group-code", participantController.verifyGroupCode);
router.get("/:eventId/participant/:performanceId/summary", participantAccess, participantController.getSummary);
router.get("/:eventId/participant/:performanceId/timeline", participantAccess, participantController.getTimeline);

/**
 * @swagger
 * /events/{eventId}/leaderboard:
 *   get:
 *     summary: Get leaderboard for event
 *     description: Host-only unrestricted. Participants see only released performances. Supports optional classification filter.
 *     tags: [Events, Results]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: classification
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *         description: "Optional limit for number of entries (default: unlimited for host, filtered then sliced for non-host)"
 *     responses:
 *       200:
 *         description: Leaderboard list
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/LeaderboardDoc'
 */
router.get("/:eventId/leaderboard", optionalAuth, resultsController.getLeaderboard);

/**
 * @swagger
 * /events/{eventId}/export-excel:
 *   post:
 *     summary: Export event leaderboard and results to Excel and return signed URL (host-only)
 *     tags: [Events, Results]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Signed URL response
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ExportExcelResponse'
 */
router.post("/:eventId/export-excel", authenticateBearer, resultsController.exportExcel);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/audio/upload-url:
 *   post:
 *     summary: Issue a signed URL for audio upload (judge-only)
 *     description: Returns a GCS signed PUT URL and storage path for uploading an audio comment. Allowed only for assigned judges and while performance status is In Progress.
 *     tags: [Events, Audio]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               mime:
 *                 type: string
 *                 example: audio/webm
 *     responses:
 *       200:
 *         description: Signed URL issued
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 url:
 *                   type: string
 *                 path:
 *                   type: string
 *                 expiresIn:
 *                   type: integer
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not an assigned judge or invalid status
 *       404:
 *         description: Event or performance not found
 */
router.post("/:eventId/performances/:performanceId/audio/upload-url", authenticateBearer, audioController.uploadUrl);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/audio/delete:
 *   post:
 *     summary: Delete previously uploaded audio (judge-only)
 *     tags: [Events, Audio]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [path]
 *             properties:
 *               path:
 *                 type: string
 *                 description: Storage path to delete
 *     responses:
 *       200:
 *         description: Deleted (idempotent)
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Event or performance not found
 */
router.post("/:eventId/performances/:performanceId/audio/delete", authenticateBearer, audioController.delete);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/audio:
 *   get:
 *     summary: List judge audio files for this performance (judge-only)
 *     tags: [Events, Audio]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Files list
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not an assigned judge
 */
router.get("/:eventId/performances/:performanceId/audio", authenticateBearer, audioController.list);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/audio/read-url:
 *   post:
 *     summary: Issue a signed URL for audio read (judge-only)
 *     tags: [Events, Audio]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [path]
 *             properties:
 *               path:
 *                 type: string
 *     responses:
 *       200:
 *         description: Signed URL issued
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not an assigned judge
 */
router.post("/:eventId/performances/:performanceId/audio/read-url", authenticateBearer, audioController.readUrl);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/video/upload-url:
 *   post:
 *     summary: Issue a signed URL for video upload (host-only)
 *     description: Returns a GCS signed PUT URL and storage path for uploading the performance video. Host-only.
 *     tags: [Events, Video]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               mime:
 *                 type: string
 *                 example: video/mp4
 *               size:
 *                 type: integer
 *                 description: File size in bytes (for validation against limits)
 *     responses:
 *       200:
 *         description: Signed URL issued
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 url:
 *                   type: string
 *                 path:
 *                   type: string
 *                 expiresIn:
 *                   type: integer
 *                 downloadUrl:
 *                   type: string
 *                 token:
 *                   type: string
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Event or performance not found
 */
router.post("/:eventId/performances/:performanceId/video/upload-url", authenticateBearer, videoController.uploadUrl);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/video/delete:
 *   post:
 *     summary: Delete previously uploaded video (host-only)
 *     tags: [Events, Video]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [path]
 *             properties:
 *               path:
 *                 type: string
 *                 description: Storage path to delete
 *     responses:
 *       200:
 *         description: Deleted (idempotent)
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Event or performance not found
 */
router.post("/:eventId/performances/:performanceId/video/delete", authenticateBearer, videoController.delete);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/video:
 *   get:
 *     summary: List performance video files (host-only)
 *     tags: [Events, Video]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Files list
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 */
router.get("/:eventId/performances/:performanceId/video", authenticateBearer, videoController.list);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/video/read-url:
 *   post:
 *     summary: Issue a signed URL for video read (host-only)
 *     tags: [Events, Video]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [path]
 *             properties:
 *               path:
 *                 type: string
 *     responses:
 *       200:
 *         description: Signed URL issued
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 */
router.post("/:eventId/performances/:performanceId/video/read-url", authenticateBearer, videoController.readUrl);
router.post("/:eventId/performances/:performanceId/verify-password", performanceController.verifyPassword);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/scores:
 *   post:
 *     summary: Submit or update judge score for a performance
 *     description: Judge-only. Submits scores per category and a comment. Overwrites previous submission by the same judge.
 *     tags: [Events, Scores]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [items]
 *             properties:
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     categoryId:
 *                       type: string
 *                     score:
 *                       type: number
 *                       minimum: 0
 *                       maximum: 100
 *                     comment:
 *                       type: string
 *               comment:
 *                 type: string
 *     responses:
 *       200:
 *         description: Score saved
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ScoreDoc'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not assigned judge for one or more categories
 *       404:
 *         description: Event or Performance not found
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances/:performanceId/scores", authenticateBearer, scoreController.upsert);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/scores:
 *   get:
 *     summary: Get scores for a performance
 *     description: Host sees all + aggregate; judge sees own; public sees aggregate only if performance released.
 *     tags: [Events, Scores]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Scores response depending on role
 *         content:
 *           application/json:
 *             schema:
 *               oneOf:
 *                 - $ref: '#/components/schemas/ScoresHostResponse'
 *                 - $ref: '#/components/schemas/ScoresJudgeResponse'
 *                 - $ref: '#/components/schemas/ScoresPublicResponse'
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Event or Performance not found
 *       500:
 *         description: Internal server error
 */
router.get("/:eventId/performances/:performanceId/scores", optionalAuth, scoreController.getForPerformance);

/**
 * @swagger
 * /events/{eventId}/performances/{performanceId}/reset-password:
 *   post:
 *     summary: Reset or set a new group password for performance
 *     description: Host-only. Generates a random password or uses provided newGroupPasswordPlain, stores hashed value and returns the plain new password.
 *     tags: [Events, Performances]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: performanceId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               newGroupPasswordPlain:
 *                 type: string
 *                 description: Optional explicit new password (6..64)
 *               length:
 *                 type: integer
 *                 description: Optional length for generated password (6..32)
 *     responses:
 *       200:
 *         description: Password reset
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 newGroupPassword:
 *                   type: string
 *                   description: The new plain password (show once)
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Performance not found
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/performances/:performanceId/reset-password", authenticateBearer, performanceController.resetPassword);

/**
 * @swagger
 * /events/{eventId}/sse-token:
 *   post:
 *     summary: Issue short-lived SSE access token (host-only)
 *     description: Returns a signed short-lived token bound to the host uid (sub) and eventId (aud) for connecting to the SSE stream.
 *     tags: [Events, Realtime]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: SSE access token issued
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 access:
 *                   type: string
 *                   description: Short-lived signed access token
 *                 exp:
 *                   type: integer
 *                   description: Expiration time (unix seconds)
 *                 jti:
 *                   type: string
 *                   description: Token ID (for potential revocation)
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Host only
 *       404:
 *         description: Event not found
 *       429:
 *         description: Rate limited
 *       500:
 *         description: Internal server error
 */
router.post("/:eventId/sse-token", authenticateBearer, eventController.issueSseToken);

/**
 * @swagger
 * /events/{eventId}/stream:
 *   get:
 *     summary: SSE stream for event updates
 *     description: Establishes an SSE connection streaming event, categories, and performances updates. Requires short-lived access token in query.
 *     tags: [Events, Realtime]
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: access
 *         required: true
 *         schema:
 *           type: string
 *         description: Short-lived access token obtained from POST /events/{eventId}/sse-token
 *     responses:
 *       200:
 *         description: SSE stream established
 *       401:
 *         description: Invalid/missing access token
 *       403:
 *         description: Invalid audience (eventId mismatch)
 *       404:
 *         description: Event not found
 *       429:
 *         description: Too many concurrent connections
 *       500:
 *         description: Internal server error
 */
router.get("/:eventId/stream", eventController.eventStream);

export default router;
