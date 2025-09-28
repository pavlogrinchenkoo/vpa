## Realtime (SSE)

This backend exposes a secure Server‑Sent Events (SSE) stream per event. Access is granted via a short‑lived token bound to user (host) and event.

### 1) Issue SSE Access Token

POST `/events/{eventId}/sse-token` (host-only)

Headers:
- Authorization: Bearer <Firebase ID Token>

Response:
```
{
  "access": "<signed-token>",
  "exp": 1727000000,
  "jti": "Z3Jlc2g2Z3R4c2..."
}
```

Notes:
- Token TTL defaults to 600 seconds (10 minutes). See env `SSE_TOKEN_TTL_SEC`.
- Rate‑limited per uid+event via `SSE_TOKEN_ISSUE_LIMIT_PER_MIN`.

### 2) Open SSE Stream

GET `/events/{eventId}/stream?access=<token>`

Headers:
- Accept: text/event-stream

curl example:
```
curl -N -H "Accept: text/event-stream" \
  "http://localhost:3000/events/<eventId>/stream?access=<ACCESS_TOKEN>"
```

Browser example (EventSource):
```
const es = new EventSource(`/events/${eventId}/stream?access=${encodeURIComponent(access)}`);

es.addEventListener('ready', (e) => {
  console.log('ready', JSON.parse(e.data));
});

es.addEventListener('initial_snapshot', (e) => {
  const snapshot = JSON.parse(e.data);
  // snapshot = { event, categories, performances }
});

es.addEventListener('event_updated', (e) => {
  const ev = JSON.parse(e.data);
});

es.addEventListener('category_upserted', (e) => {
  const c = JSON.parse(e.data);
});

es.addEventListener('category_deleted', (e) => {
  const { id } = JSON.parse(e.data);
});

es.addEventListener('performance_added', (e) => {
  const p = JSON.parse(e.data);
});

es.addEventListener('performance_updated', (e) => {
  const p = JSON.parse(e.data);
});

es.addEventListener('performance_deleted', (e) => {
  const { id } = JSON.parse(e.data);
});

es.addEventListener('heartbeat', (e) => {
  // keep-alive
});

es.addEventListener('error', (e) => {
  console.warn('sse error', e);
});
```

### Event Catalog
- `ready` — handshake with `{ eventId, uid, ts }`
- `initial_snapshot` — minimal snapshot `{ event, categories, performances }`
- `event_updated` — `{ id, title, date, public, released, updatedAt }`
- `category_upserted` / `category_deleted`
- `performance_added` / `performance_updated` / `performance_deleted`
- `heartbeat` — `{ ts }` every ~25s (configurable via `SSE_HEARTBEAT_MS`)

### Reconnection & Token Refresh
- If the connection drops, the client should re‑connect.
- Access tokens are short‑lived; refresh by calling `POST /events/{eventId}/sse-token` and re‑opening the stream with a new `access`.
- Concurrency is limited per uid+event (see `SSE_MAX_CONNECTIONS_PER_USER`).

# Firebase Phone Authentication API

A production-ready REST API built with Express.js and TypeScript for Firebase phone authentication. This API provides secure phone number verification using Firebase Identity Toolkit with bearer token authentication.

## Features

- 🔐 **Phone Authentication**: SMS-based verification using Firebase Identity Toolkit
- 🔑 **Bearer Token Authentication**: Secure JWT-based authentication using Firebase ID tokens
- 🛡️ **Security**: Rate limiting, CORS, Helmet, input validation with Zod
- 📱 **Production Ready**: Comprehensive error handling, logging, and monitoring
- 🧪 **Testing**: Unit tests with Jest and mocked Firebase services
- 📚 **TypeScript**: Full type safety and IntelliSense support
- 📖 **API Documentation**: Interactive Swagger UI documentation with OpenAPI 3.0 specification

## Architecture Overview

### Authentication Flow

1. **Phone Verification Start** (`POST /auth/phone/start`)
   - Client sends phone number (optionally with reCAPTCHA token)
   - Server calls Firebase Identity Toolkit to send SMS
   - Returns `sessionInfo` for code verification

2. **Code Verification** (`POST /auth/phone/verify`)
   - Client sends `sessionInfo` and SMS code
   - Server verifies code with Firebase
   - Returns Firebase ID token and refresh token

3. **Authenticated Requests** (`GET /me`)
   - Client sends requests with Bearer token in Authorization header
   - Server verifies ID token with Firebase Admin SDK
   - Returns user profile information

4. **Logout** (`POST /auth/logout`)
   - Server revokes refresh tokens for the authenticated user
   - Client should discard stored tokens

### Why Bearer Tokens?

- **Stateless**: No server-side session storage required
- **Scalability**: Easy to scale across multiple servers
- **Mobile-Friendly**: Works seamlessly with mobile applications
- **Standard**: Industry-standard JWT-based authentication
- **Flexibility**: Can be stored in various client-side storage options

## Quick Start

### Prerequisites

- Node.js 18+ 
- Firebase project with Authentication enabled
- Phone authentication provider enabled in Firebase Console

### Installation

1. **Clone and install dependencies**
```bash
git clone <repository-url>
cd firebase-phone-auth-api
npm install
```

2. **Configure Firebase**
   - Go to Firebase Console > Project Settings > Service Accounts
   - Generate a new private key and download the JSON file
   - Go to Project Settings > General and copy the Web API Key

3. **Environment Setup**
```bash
cp .env.example .env
# Edit .env with your Firebase configuration
```

4. **Start Development Server**
```bash
npm run dev
```

The server will start on `http://localhost:3000`

## Interactive API Documentation

This API includes comprehensive interactive documentation powered by Swagger UI. Once the server is running, you can access the documentation at:

**🌐 Swagger UI: `http://localhost:3000/api-docs`**

### What's Included

- **📋 Complete API Reference**: All endpoints with detailed descriptions
- **🔧 Interactive Testing**: Test API endpoints directly from the browser
- **📊 Request/Response Schemas**: Detailed data models and examples
- **🔐 Authentication Support**: Built-in bearer token authentication testing
- **📱 Mobile Friendly**: Responsive design that works on all devices

### Features

- **Authentication Endpoints**: Phone verification, token management, user profile
- **User Management**: CRUD operations for user data
- **System Endpoints**: Health checks and API information
- **Comprehensive Schemas**: All request/response models with examples
- **Security Definitions**: Bearer token authentication setup

The Swagger documentation is automatically generated from the code and stays in sync with the API implementation.

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `PORT` | Server port (default: 3000) | No |
| `NODE_ENV` | Environment (development/production) | No |
| `FIREBASE_PROJECT_ID` | Firebase project ID | Yes |
| `FIREBASE_CLIENT_EMAIL` | Service account email | Yes |
| `FIREBASE_PRIVATE_KEY` | Service account private key | Yes |
| `FIREBASE_API_KEY` | Firebase Web API key | Yes |
| `SESSION_COOKIE_SECRET` | Secret for cookie signing | Yes |
| `ALLOWED_ORIGINS` | CORS origins (production) | No |
| `SSE_TOKEN_SECRET` | Secret for signing SSE access tokens (HS256) | Yes |
| `SSE_TOKEN_TTL_SEC` | TTL for SSE access tokens in seconds (default: 600) | No |
| `SSE_TOKEN_ISS` | Token issuer string (default: vpa-sse) | No |
| `SSE_TOKEN_ISSUE_LIMIT_PER_MIN` | Max token issues per uid+event per minute (default: 6) | No |
| `SSE_MAX_CONNECTIONS_PER_USER` | Max concurrent SSE connections per uid+event (default: 2) | No |
| `SSE_HEARTBEAT_MS` | Heartbeat interval for SSE clients in ms (default: 25000) | No |
| `FUNCTIONS_REGION` | Cloud Functions region for deployment (default: us-central1) | No |

### SSE Token Service configuration
- `SSE_TOKEN_SECRET`: used to HMAC-sign short-lived SSE access tokens.
- `SSE_TOKEN_TTL_SEC`: token lifetime in seconds (recommend 600).
- `SSE_TOKEN_ISS`: issuer value to validate in token payload.
- `SSE_TOKEN_ISSUE_LIMIT_PER_MIN`: simple per-minute rate limit for token issuance per uid+event.

### SSE Infrastructure notes
- Cloud Functions runtime is configured with extended timeout and region (see `src/index.ts`).
- Use `FUNCTIONS_REGION` to change the deployment region.
- CORS is centralized via `ALLOWED_ORIGINS` and applied globally (see `src/app.ts`).
- SSE responses set `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform` to avoid buffering/compression issues.

## Firebase Setup

1. **Enable Phone Authentication**
   - Firebase Console > Authentication > Sign-in method
   - Enable "Phone" provider

2. **Configure reCAPTCHA** (Recommended)
   - Firebase Console > Authentication > Settings
   - Configure reCAPTCHA for phone authentication

3. **Service Account**
   - Firebase Console > Project Settings > Service Accounts
   - Generate new private key
   - Use the downloaded JSON for environment variables

## API Documentation

### Base URL
- Development: `http://localhost:3000`
- Production: `https://your-domain.com`

### Authentication Endpoints

#### 1. Start Phone Verification

**POST** `/auth/phone/start`

{{ ... }}
Send SMS verification code to phone number.

**Request Body:**
```json
{
  "phone": "+1234567890",
  "recaptchaToken": "optional-recaptcha-token"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "sessionInfo": "session-info-string",
    "success": true
  },
  "message": "Verification code sent successfully"
}
```

**Rate Limits:**
- 3 requests per hour per IP+phone
- 5 general auth requests per 15 minutes per IP+phone

#### 2. Verify SMS Code

**POST** `/auth/phone/verify`

Verify SMS code and get Firebase tokens.

**Request Body:**
```json
{
  "sessionInfo": "session-info-from-start",
  "code": "123456"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "idToken": "firebase-id-token",
    "refreshToken": "firebase-refresh-token",
    "user": {
      "uid": "firebase-user-id",
      "phoneNumber": "+1234567890"
    },
    "success": true
  },
  "message": "Phone number verified successfully"
}
```

#### 3. Logout

**POST** `/auth/logout`

Revoke refresh tokens for the authenticated user.

**Response:**
```json
{
  "success": true,
  "message": "Logged out successfully"
}
```

#### 4. Get User Profile

**GET** `/me`

Get current user profile (requires authentication).

**Headers:** `Authorization: Bearer <firebase-id-token>`

**Response:**
```json
{
  "success": true,
  "data": {
    "uid": "firebase-user-id",
    "phoneNumber": "+1234567890",
    "customClaims": {}
  },
  "message": "Profile retrieved successfully"
}
```

#### 5. Check Auth Status

**GET** `/auth/status`

Check authentication status without requiring auth.

**Response:**
```json
{
  "success": true,
  "data": {
    "isAuthenticated": true,
    "user": {
      "uid": "firebase-user-id",
      "phoneNumber": "+1234567890"
    }
  },
  "message": "User is authenticated"
}
```

### Utility Endpoints

#### Health Check

**GET** `/health`

Server health and status information.

**Response:**
```json
{
  "success": true,
  "message": "Server is running",
  "timestamp": "2024-01-01T00:00:00.000Z",
  "environment": "development"
}
```

#### API Information

**GET** `/`

API documentation and available endpoints.

## cURL Examples

### Complete Authentication Flow

1. **Send verification code:**
```bash
curl -X POST http://localhost:3000/auth/phone/start \
  -H "Content-Type: application/json" \
  -d '{"phone": "+1234567890"}'
```

2. **Verify SMS code:**
```bash
curl -X POST http://localhost:3000/auth/phone/verify \
  -H "Content-Type: application/json" \
  -d '{
    "sessionInfo": "SESSION_INFO_FROM_STEP_1",
    "code": "123456"
  }'
```

3. **Access protected endpoint:**
```bash
curl -X GET http://localhost:3000/me \
  -H "Authorization: Bearer ID_TOKEN_FROM_STEP_2"
```

4. **Logout:**
```bash
curl -X POST http://localhost:3000/auth/logout \
  -H "Authorization: Bearer ID_TOKEN_FROM_STEP_2"
```

### Error Handling Examples

**Invalid phone number:**
```bash
curl -X POST http://localhost:3000/auth/phone/start \
  -H "Content-Type: application/json" \
  -d '{"phone": "invalid"}'
```

**Response:**
```json
{
  "success": false,
  "error": "phone: Invalid phone number format. Use international format (e.g., +1234567890)"
}
```

## Development

### Scripts

```bash
# Development with hot reload
npm run dev

# Build TypeScript
npm run build

# Start production server
npm start

# Run tests
npm test

# Run tests in watch mode
npm run test:watch

# Lint code
npm run lint

# Fix linting issues
npm run lint:fix
```

### Project Structure

```
src/
├── app.ts                 # Express app configuration
├── index.ts              # Server entry point
├── config/
│   └── firebase.ts       # Firebase configuration
├── controllers/
│   └── auth.controller.ts # Authentication business logic
├── middleware/
│   └── auth.ts           # Authentication & rate limiting middleware
├── routes/
│   └── auth.ts           # Route definitions
├── services/
│   └── firebase.service.ts # Firebase service layer
├── types/
│   └── auth.ts           # TypeScript type definitions
└── utils/
    └── errors.ts         # Error handling utilities
```

## Testing

### Running Tests

```bash
# Run all tests
npm test

# Run tests with coverage
npm run test -- --coverage

# Run specific test file
npm test auth.controller.test.ts
```

### Test Structure

Tests are located in `src/**/__tests__/` directories and use Jest with mocked Firebase services.

## Security Considerations

### Rate Limiting

- **SMS sending**: 3 requests/hour per IP+phone
- **Code verification**: 10 requests/15min per IP+session
- **General API**: 100 requests/15min per IP

### Input Validation

- Phone numbers: International format validation
- Verification codes: Numeric, 4-8 digits
- All inputs sanitized with Zod schemas

### Session Security

- HTTP-only cookies prevent XSS
- Secure flag for HTTPS-only transmission
- SameSite=strict prevents CSRF
- 5-day expiration with server-side validation

### Error Handling

- No sensitive information in error messages
- Detailed logging for debugging
- Production vs development error responses

## Production Deployment

### Environment Setup

1. **Set production environment variables**
2. **Configure HTTPS** (required for secure cookies)
3. **Set up proper CORS origins**
4. **Configure Firebase project for production**
5. **Set up monitoring and logging**

### Docker Deployment

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
```

### Health Checks

The `/health` endpoint provides server status for load balancers and monitoring systems.

## Troubleshooting

### Common Issues

1. **"Missing Firebase configuration"**
   - Verify all environment variables are set
   - Check Firebase service account permissions

2. **"Invalid phone number format"**
   - Use international format: +1234567890
   - Ensure country code is included

3. **"Session cookie expired"**
   - Session cookies expire after 5 days
   - Re-authenticate using the phone flow

4. **Rate limiting errors**
   - Wait for rate limit window to reset
   - Implement exponential backoff in clients

### Debug Mode

Set `NODE_ENV=development` for detailed error messages and logging.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Add tests for new functionality
4. Ensure all tests pass
5. Submit a pull request

## License

MIT License - see LICENSE file for details.

## Support

For issues and questions:
- Create an issue in the repository
- Check the troubleshooting section
- Review Firebase documentation for authentication setup