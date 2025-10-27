import swaggerJsdoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "Jukebox Backend API",
      version: "1.0.0",
      description: "Firebase Phone Authentication API for Jukebox application",
      contact: {
        name: "API Support",
        email: "support@jukebox.com",
      },
    },
    servers: [
      {
        url: process.env.NODE_ENV === "production" 
          ? "https://your-production-url.com" 
          : "http://localhost:3000",
        description: process.env.NODE_ENV === "production" 
          ? "Production server" 
          : "Development server",
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description: "Firebase ID Token",
        },
      },
      schemas: {
        // Auth Schemas
        PhoneAuthStartRequest: {
          type: "object",
          required: ["phone"],
          properties: {
            phone: {
              type: "string",
              description: "Phone number in international format",
              example: "+1234567890",
            },
            recaptchaToken: {
              type: "string",
              description: "Optional reCAPTCHA token for spam protection",
            },
          },
        },
        PhoneAuthStartResponse: {
          type: "object",
          properties: {
            sessionInfo: {
              type: "string",
              description: "Session info for code verification",
              example: "session_info_token_here"
            },
            success: {
              type: "boolean",
              example: true,
            },
          },
        },
        PhoneAuthVerifyRequest: {
          type: "object",
          required: ["sessionInfo", "code"],
          properties: {
            sessionInfo: {
              type: "string",
              description: "Session info from phone auth start",
            },
            code: {
              type: "string",
              description: "SMS verification code",
              example: "123456",
            },
          },
        },
        PhoneAuthVerifyResponse: {
          type: "object",
          properties: {
            idToken: {
              type: "string",
              description: "Firebase ID token",
            },
            refreshToken: {
              type: "string", 
              description: "Firebase refresh token",
            },
            user: {
              type: "object",
              properties: {
                uid: {
                  type: "string",
                  description: "Firebase user ID",
                },
                phoneNumber: {
                  type: "string",
                  description: "User phone number",
                },
              },
            },
            success: {
              type: "boolean",
              example: true,
            },
          },
        },
        UserProfile: {
          type: "object",
          properties: {
            uid: {
              type: "string",
              description: "Firebase user ID",
            },
            phoneNumber: {
              type: "string",
              description: "User phone number",
            },
            customClaims: {
              type: "object",
              description: "Custom claims from Firebase",
              additionalProperties: true,
            },
          },
        },
        AuthStatusResponse: {
          type: "object",
          properties: {
            isAuthenticated: {
              type: "boolean",
              description: "Whether user is authenticated",
            },
            user: {
              oneOf: [
                {$ref: "#/components/schemas/UserProfile"},
                {type: "null"},
              ],
            },
          },
        },
        // User Schemas
        User: {
          type: "object",
          properties: {
            id: {
              type: "string",
              description: "User ID",
            },
            name: {
              type: "string",
              description: "User name",
              example: "John Doe",
            },
            email: {
              oneOf: [
                {
                  type: "string",
                  format: "email",
                  description: "User email address",
                  example: "john.doe@example.com",
                },
                {type: "null"},
              ],
            },
            phoneNumber: {
              oneOf: [
                {type: "string", description: "User phone number"},
                {type: "null"}
              ],
            },
            role: {
              type: "string",
              enum: ["host", "judge", "participant"],
              description: "User role (set at creation and not editable via update endpoint)",
            },
            createdAt: {
              type: "string",
              format: "date-time",
              description: "User creation timestamp",
            },
            updatedAt: {
              type: "string",
              format: "date-time",
              description: "User last update timestamp",
            },
          },
        },
        CreateUserRequest: {
          type: "object",
          required: ["name", "uid", "email", "role"],
          properties: {
            name: {
              type: "string",
              description: "User name",
              example: "John Doe",
            },
            uid: {
              type: "string",
              description: "Firebase UID (will be used as User document ID)",
              example: "abc123UID",
            },
            email: {
              type: "string",
              format: "email",
              description: "User email address",
              example: "john.doe@example.com",
            },
            role: {type: "string", enum: ["host", "judge", "participant"], description: "User role"},
          },
        },
        UpdateUserRequest: {
          type: "object",
          properties: {
            name: {
              type: "string",
              description: "User name",
              example: "John Doe",
            },
            email: {
              type: "string",
              format: "email",
              description: "User email address",
              example: "john.doe@example.com",
            },
            // role is intentionally omitted from update to prevent changes via API
          },
        },
        // Event/Category/Performance Schemas (Stage 3)
        Event: {
          type: "object",
          properties: {
            id: {type: "string"},
            title: {type: "string"},
            date: {type: "string", format: "date-time"},
            public: {type: "boolean"},
            hostId: {type: "string"},
            released: {type: "boolean"},
            createdAt: {type: "string", format: "date-time"},
            updatedAt: {type: "string", format: "date-time"},
            settings: {
              type: "object",
              properties: {
                blocksEnabled: {type: "boolean"},
                tieBreakBlockId: {oneOf: [{type: "string"}, {type: "null"}]},
              },
            },
          },
        },
        CreateEventRequest: {
          type: "object",
          required: ["title", "date", "public"],
          properties: {
            title: {type: "string", example: "City Dance Cup"},
            date: {oneOf: [{type: "string", format: "date-time"}, {type: "number"}]},
            public: {type: "boolean"},
          },
        },
        Category: {
          type: "object",
          properties: {
            id: {type: "string"},
            name: {type: "string"},
            color: {type: "string", description: "Color hex or name", example: "#ff6600"},
            weight: {type: "number", description: "Normalized weight 0..1"},
            judgeId: {oneOf: [{type: "string"}, {type: "null"}]},
            createdAt: {type: "string", format: "date-time"},
            updatedAt: {type: "string", format: "date-time"},
          },
        },
        Block: {
          type: "object",
          properties: {
            id: {type: "string"},
            name: {type: "string"},
            key: {type: "string"},
            order: {oneOf: [{type: "integer"}, {type: "null"}]},
            color: {oneOf: [{type: "string"}, {type: "null"}]},
            createdAt: {oneOf: [{type: "string", format: "date-time"}, {type: "null"}]},
            updatedAt: {oneOf: [{type: "string", format: "date-time"}, {type: "null"}]},
          },
        },
        BlocksListResponse: {
          type: "array",
          items: {$ref: "#/components/schemas/Block"},
        },
        UpsertCategoryRequest: {
          type: "object",
          required: ["name", "color", "weight", "blockId"],
          properties: {
            categoryId: {type: "string", description: "Provide to update; omit to create"},
            name: {type: "string"},
            color: {type: "string"},
            weight: {type: "number", description: "0..1 or 0..100 (percent), normalized to 0..1"},
            judgeEmail: {
              oneOf: [{type: "string", format: "email"}, {type: "null"}],
              description: "Optional judge email; will be resolved to judgeId server-side",
            },
            blockId: {type: "string", description: "Block ID this category belongs to"},
          },
        },
        DeleteCategoryRequest: {
          type: "object",
          required: ["categoryId"],
          properties: {
            categoryId: {type: "string"},
          },
        },
        Performance: {
          type: "object",
          properties: {
            id: {type: "string"},
            name: {type: "string"},
            status: {type: "string", enum: ["Pending", "In Progress", "Evaluated"]},
            groupPasswordHash: {type: "string", description: "Hashed group password"},
            videoUrl: {oneOf: [{type: "string", format: "url"}, {type: "null"}]},
            videoStartTs: {oneOf: [{type: "integer"}, {type: "null"}]},
            scheduledAt: {oneOf: [{type: "string", format: "date-time"}, {type: "null"}]},
            startedAt: {oneOf: [{type: "string", format: "date-time"}, {type: "null"}]},
            evaluatedAt: {oneOf: [{type: "string", format: "date-time"}, {type: "null"}]},
            released: {type: "boolean"},
            scoringEnabled: {oneOf: [{type: "boolean"}, {type: "null"}], description: "When In Progress, whether scoring is enabled (false => commenting-only)"},
            createdAt: {type: "string", format: "date-time"},
            updatedAt: {type: "string", format: "date-time"},
          },
        },
        // Listing/Details Schemas
        EventListItem: {
          type: "object",
          properties: {
            id: {type: "string"},
            title: {type: "string"},
            date: {type: "string", format: "date-time"},
            public: {type: "boolean"},
            released: {type: "boolean"},
          },
        },
        EventListResponse: {
          type: "array",
          items: {$ref: "#/components/schemas/EventListItem"},
        },
        JudgeInfo: {
          type: "object",
          properties: {
            uid: {type: "string"},
            email: {oneOf: [{type: "string", format: "email"}, {type: "null"}]},
            displayName: {oneOf: [{type: "string"}, {type: "null"}]},
          },
        },
        CategoryWithJudge: {
          allOf: [
            {$ref: "#/components/schemas/Category"},
            {
              type: "object",
              properties: {
                judge: {oneOf: [{$ref: "#/components/schemas/JudgeInfo"}, {type: "null"}]},
              },
            },
          ],
        },
        EventDetails: {
          type: "object",
          properties: {
            event: {$ref: "#/components/schemas/Event"},
            categories: {
              type: "array",
              items: {$ref: "#/components/schemas/CategoryWithJudge"},
            },
            performances: {
              type: "array",
              items: {$ref: "#/components/schemas/Performance"},
            },
          },
        },
        CategoriesListResponse: {
          type: "array",
          items: {$ref: "#/components/schemas/Category"},
        },
        PerformancesListResponse: {
          type: "array",
          items: {$ref: "#/components/schemas/Performance"},
        },
        // --- SSE Schemas ---
        SseReady: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["ready"]},
            data: {
              type: "object",
              properties: {
                eventId: {type: "string"},
                uid: {type: "string"},
                ts: {type: "integer", description: "epoch ms"},
              },
            },
          },
        },
        SseHeartbeat: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["heartbeat"]},
            data: {
              type: "object",
              properties: {
                ts: {type: "integer", description: "epoch ms"},
              },
            },
          },
        },
        SseInitialSnapshot: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["initial_snapshot"]},
            data: {
              type: "object",
              properties: {
                event: {
                  type: "object",
                  properties: {
                    id: {type: "string"},
                    title: {type: "string"},
                    date: {oneOf: [{type: "string", format: "date-time"}, {type: "null"}]},
                    public: {type: "boolean"},
                    released: {type: "boolean"},
                    updatedAt: {oneOf: [{type: "integer"}, {type: "null"}]},
                  },
                },
                categories: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: {type: "string"},
                      name: {type: "string"},
                      order: {oneOf: [{type: "integer"}, {type: "null"}]},
                      judgeId: {oneOf: [{type: "string"}, {type: "null"}]},
                      blockId: {oneOf: [{type: "string"}, {type: "null"}]},
                      updatedAt: {oneOf: [{type: "integer"}, {type: "null"}]},
                    },
                  },
                },
                performances: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: {type: "string"},
                      title: {oneOf: [{type: "string"}, {type: "null"}]},
                      categoryId: {oneOf: [{type: "string"}, {type: "null"}]},
                      order: {oneOf: [{type: "integer"}, {type: "null"}]},
                      released: {type: "boolean"},
                      updatedAt: {oneOf: [{type: "integer"}, {type: "null"}]},
                    },
                  },
                },
              },
            },
          },
        },
        SseEventUpdated: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["event_updated"]},
            data: {
              type: "object",
              properties: {
                id: {type: "string"},
                title: {type: "string"},
                date: {oneOf: [{type: "string", format: "date-time"}, {type: "null"}]},
                public: {type: "boolean"},
                released: {type: "boolean"},
                updatedAt: {oneOf: [{type: "integer"}, {type: "null"}]},
              },
            },
          },
        },
        SseCategoryUpserted: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["category_upserted"]},
            data: {
              type: "object",
              properties: {
                id: {type: "string"},
                name: {type: "string"},
                order: {oneOf: [{type: "integer"}, {type: "null"}]},
                judgeId: {oneOf: [{type: "string"}, {type: "null"}]},
                updatedAt: {oneOf: [{type: "integer"}, {type: "null"}]},
              },
            },
          },
        },
        SseCategoryDeleted: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["category_deleted"]},
            data: {
              type: "object",
              properties: {id: {type: "string"}},
            },
          },
        },
        SsePerformanceUpserted: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["performance_added", "performance_updated"]},
            data: {
              type: "object",
              properties: {
                id: {type: "string"},
                title: {oneOf: [{type: "string"}, {type: "null"}]},
                categoryId: {oneOf: [{type: "string"}, {type: "null"}]},
                order: {oneOf: [{type: "integer"}, {type: "null"}]},
                released: {type: "boolean"},
                updatedAt: {oneOf: [{type: "integer"}, {type: "null"}]},
              },
            },
          },
        },
        SsePerformanceDeleted: {
          type: "object",
          properties: {
            event: {type: "string", enum: ["performance_deleted"]},
            data: {type: "object", properties: {id: {type: "string"}}},
          },
        },
        // Verify Password
        VerifyPasswordRequest: {
          type: "object",
          required: ["groupPasswordPlain"],
          properties: {
            groupPasswordPlain: {type: "string"},
          },
        },
        VerifyPasswordResponse: {
          type: "object",
          properties: {
            access: {type: "string"},
            tokenType: {type: "string", enum: ["group"]},
            expiresIn: {type: "integer"},
          },
        },
        // Scores
        ScoreItem: {
          type: "object",
          properties: {
            categoryId: {type: "string"},
            score: {type: "number", minimum: 0, maximum: 100},
            comment: {type: "string"},
          },
          required: ["categoryId", "score"],
        },
        ScoreInput: {
          type: "object",
          required: ["items"],
          properties: {
            items: {type: "array", items: {$ref: "#/components/schemas/ScoreItem"}},
            comment: {type: "string"},
          },
        },
        ScoreDoc: {
          type: "object",
          properties: {
            id: {type: "string"},
            judgeUid: {type: "string"},
            items: {type: "array", items: {$ref: "#/components/schemas/ScoreItem"}},
            total: {type: "number", minimum: 0, maximum: 100},
            comment: {type: "string"},
            createdAt: {type: "string", format: "date-time"},
            updatedAt: {type: "string", format: "date-time"},
          },
        },
        ScoresAggregate: {
          type: "object",
          properties: {
            count: {type: "integer"},
            avgTotal: {type: "number"},
            perCategory: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  categoryId: {type: "string"},
                  avg: {type: "number"},
                  count: {type: "integer"},
                },
              },
            },
          },
        },
        ScoresHostResponse: {
          type: "object",
          properties: {
            role: {type: "string", enum: ["host"]},
            scores: {type: "array", items: {$ref: "#/components/schemas/ScoreDoc"}},
            aggregate: {$ref: "#/components/schemas/ScoresAggregate"},
          },
        },
        ScoresJudgeResponse: {
          type: "object",
          properties: {
            role: {type: "string", enum: ["judge"]},
            score: {oneOf: [{$ref: "#/components/schemas/ScoreDoc"}, {type: "null"}]},
          },
        },
        ScoresPublicResponse: {
          type: "object",
          properties: {
            role: {type: "string", enum: ["public"]},
            aggregate: {$ref: "#/components/schemas/ScoresAggregate"},
          },
        },
        // --- Results & Leaderboard Schemas ---
        ResultCategoryEntry: {
          type: "object",
          properties: {
            categoryId: {type: "string"},
            categoryName: {type: "string"},
            color: {type: "string"},
            weight: {type: "number", minimum: 0, maximum: 1},
            judgeId: {type: "string"},
            judgeName: {oneOf: [{type: "string"}, {type: "null"}]},
            score: {type: "number", minimum: 0, maximum: 100},
          },
          required: ["categoryId", "categoryName", "color", "weight", "judgeId", "score"],
        },
        PerformanceResultDoc: {
          type: "object",
          properties: {
            performanceId: {type: "string"},
            categories: {type: "array", items: {$ref: "#/components/schemas/ResultCategoryEntry"}},
            blocks: {
              type: "object",
              description: "Totals by blockId",
              additionalProperties: {type: "number", minimum: 0, maximum: 100},
            },
            total: {type: "number", minimum: 0, maximum: 100},
            computedAt: {type: "string", format: "date-time"},
          },
          required: ["performanceId", "categories", "total", "computedAt"],
        },
        LeaderboardDoc: {
          type: "object",
          properties: {
            performanceId: {type: "string"},
            performanceName: {type: "string"},
            classification: {oneOf: [{type: "string"}, {type: "null"}]},
            total: {type: "number", minimum: 0, maximum: 100},
            blocks: {
              type: "object",
              description: "Totals by blockId",
              additionalProperties: {type: "number", minimum: 0, maximum: 100},
            },
            placeOverall: {type: "integer", minimum: 1},
            placeInClass: {type: "integer", minimum: 1},
          },
          required: ["performanceId", "performanceName", "total", "placeOverall"],
        },
        ExportExcelResponse: {
          type: "object",
          properties: {
            url: {type: "string"},
            path: {type: "string"},
            expiresIn: {type: "integer"},
          },
          required: ["url", "path", "expiresIn"],
        },
        AddPerformanceRequest: {
          type: "object",
          required: ["name", "groupPasswordPlain"],
          properties: {
            name: {type: "string"},
            groupPasswordPlain: {type: "string"},
            videoUrl: {oneOf: [{type: "string", format: "url"}, {type: "null"}]},
            videoStartTs: {oneOf: [{type: "integer"}, {type: "null"}]},
          },
        },
        UpdatePerformanceRequest: {
          type: "object",
          properties: {
            name: {type: "string"},
            videoUrl: {oneOf: [{type: "string", format: "url"}, {type: "null"}]},
            videoStartTs: {oneOf: [{type: "integer"}, {type: "null"}]},
          },
        },
        // Generic Response Schemas
        SuccessResponse: {
          type: "object",
          properties: {
            success: {
              type: "boolean",
              example: true,
            },
          },
        },
        HealthResponse: {
          type: "object",
          properties: {
            status: {
              type: "string",
              example: "healthy",
            },
            timestamp: {
              type: "string",
              format: "date-time",
            },
            environment: {
              type: "string",
              example: "development",
            },
          },
        },
        ErrorResponse: {
          type: "object",
          properties: {
            status: {
              type: "integer",
              description: "HTTP status code",
              example: 400,
            },
            title: {
              type: "string",
              description: "Error message",
              example: "Validation error",
            },
            code: {
              type: "string",
              description: "Error code",
              example: "VALIDATION_ERROR",
            },
          },
        },
        // Venue Schemas
        VenueLocation: {
          type: "object",
          required: ["address", "latitude", "longitude"],
          properties: {
            address: {type: "string", description: "Physical address of the venue"},
            latitude: {type: "number", description: "Latitude coordinate"},
            longitude: {type: "number", description: "Longitude coordinate"},
          },
        },
        VenueModerator: {
          type: "object",
          required: ["role", "userId"],
          properties: {
            role: {type: "string", enum: ["admin", "moderator", "user", "owner"], description: "User role in the venue"},
            userId: {type: "string", description: "Firebase UID (equals User document ID)"},
          },
        },
        Venue: {
          type: "object",
          properties: {
            id: {type: "string", description: "Venue ID"},
            name: {type: "string"},
            description: {type: "string"},
            radius: {type: "string", enum: ["small", "medium", "large"]},
            location: {$ref: "#/components/schemas/VenueLocation"},
            moderators: {
              type: "array",
              items: {$ref: "#/components/schemas/VenueModerator"},
              minItems: 1,
            },
            type: {type: "string", enum: ["public", "private"]},
            logoUrl: {type: "string"},
            genres: {type: "array", items: {type: "string"}},
            createdAt: {type: "string", format: "date-time"},
            updatedAt: {type: "string", format: "date-time"},
          },
        },
        VenueUpdate: {
          type: "object",
          properties: {
            name: {type: "string"},
            description: {type: "string"},
            radius: {type: "string", enum: ["small", "medium", "large"]},
            location: {$ref: "#/components/schemas/VenueLocation"},
            moderators: {type: "array", items: {$ref: "#/components/schemas/VenueModerator"}, minItems: 1},
            type: {type: "string", enum: ["public", "private"]},
            logoUrl: {type: "string"},
            genres: {type: "array", items: {type: "string"}},
          },
        },
        // Spotify/Search Schemas
        SpotifyArtist: {
          type: "object",
          properties: {
            id: {type: "string"},
            name: {type: "string"},
            genres: {type: "array", items: {type: "string"}},
          },
        },
        SpotifyTrack: {
          type: "object",
          properties: {
            id: {type: "string"},
            name: {type: "string"},
            uri: {type: "string"},
            artists: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: {type: "string"},
                  name: {type: "string"},
                },
              },
            },
            imageUrl: {type: "string"},
          },
        },
        TrackWithEligibility: {
          allOf: [
            {$ref: "#/components/schemas/SpotifyTrack"},
            {
              type: "object",
              properties: {
                allowed: {type: "boolean"},
                matchedGenres: {type: "array", items: {type: "string"}},
              },
            },
          ],
        },
        SearchResponse: {
          type: "object",
          properties: {
            items: {type: "array", items: {$ref: "#/components/schemas/TrackWithEligibility"}},
            limit: {type: "integer"},
            offset: {type: "integer"},
            total: {type: "integer"},
          },
        },
        // --- Queue Schemas ---
        QueueRequestedBy: {
          type: "object",
          properties: {
            id: {type: "string"},
            role: {type: "string", enum: ["owner", "admin", "moderator", "user"]},
            name: {type: "string"},
          },
        },
        QueueItem: {
          type: "object",
          properties: {
            id: {type: "string", description: "UUID"},
            uri: {type: "string"},
            trackId: {type: "string"},
            title: {type: "string"},
            artists: {
              type: "array",
              items: {
                type: "object",
                properties: {id: {type: "string"}, name: {type: "string"}},
              },
            },
            imageUrl: {oneOf: [{type: "string"}, {type: "null"}]},
            requestedBy: {$ref: "#/components/schemas/QueueRequestedBy"},
            priceCents: {oneOf: [{type: "integer"}, {type: "null"}]},
            state: {type: "string", enum: ["queued", "playing", "done"]},
            position: {type: "integer"},
            createdAt: {type: "integer", description: "epoch ms"},
            startedAt: {type: "integer"},
            endedAt: {type: "integer"},
            durationMs: {type: "integer"},
            endedReason: {
              oneOf: [
                {type: "string", enum: ["finished", "skipped", "admin_removed", "external_removed", "error"]},
                {type: "null"},
              ],
            },
            external: {type: "boolean"},
          },
        },
        NowPlaying: {
          type: "object",
          properties: {
            uri: {type: "string"},
            trackId: {type: "string"},
            title: {type: "string"},
            artists: {
              type: "array",
              items: {
                type: "object",
                properties: {id: {type: "string"}, name: {type: "string"}},
              },
            },
            imageUrl: {oneOf: [{type: "string"}, {type: "null"}]},
            isPlaying: {type: "boolean"},
            progressMs: {type: "integer"},
            durationMs: {type: "integer"},
            startedAt: {type: "integer"},
            contextUri: {type: "string"},
          },
        },
        Queue: {
          type: "object",
          properties: {
            id: {type: "string"},
            venueId: {type: "string"},
            status: {type: "string", enum: ["active", "archived"]},
            playlistId: {type: "string"},
            snapshotId: {oneOf: [{type: "string"}, {type: "null"}]},
            deviceId: {type: "string"},
            version: {type: "integer"},
            items: {type: "array", items: {$ref: "#/components/schemas/QueueItem"}},
            nowPlaying: {oneOf: [{$ref: "#/components/schemas/NowPlaying"}, {type: "null"}]},
            lastSyncAt: {type: "integer"},
            autoSync: {type: "boolean"},
            sourceOfTruth: {type: "string", enum: ["spotify"], description: "Source of truth for sync"},
            createdAt: {type: "integer"},
            updatedAt: {type: "integer"},
          },
        },
        QueueAddItemRequest: {
          type: "object",
          required: ["uri", "trackId", "title", "artists"],
          properties: {
            uri: {type: "string", description: "spotify:track:..."},
            trackId: {type: "string"},
            title: {type: "string"},
            artists: {
              type: "array",
              items: {
                type: "object",
                required: ["id", "name"],
                properties: {id: {type: "string"}, name: {type: "string"}},
              },
            },
            imageUrl: {oneOf: [{type: "string"}, {type: "null"}]},
            priceCents: {oneOf: [{type: "integer", minimum: 0}, {type: "null"}]},
          },
        },
        MoveItemRequest: {
          type: "object",
          required: ["insertBefore"],
          properties: {
            insertBefore: {type: "integer", minimum: 0},
          },
        },
        SyncStateResponse: {
          type: "object",
          properties: {
            running: {type: "boolean"},
          },
        },
      },
    },
    security: [],
  },
  apis: [
    "./src/routes/*.ts",
    "./src/app.ts",
  ],
};

const specs = swaggerJsdoc(options);

export {specs, swaggerUi};