# WhatsApp AI Customer Service System - Technical Architecture

## System Overview

This is a comprehensive WhatsApp AI-powered customer service system built with a focus on privacy, security, and scalability. AI credentials and provider settings are managed from the backend database (AiConfig, SystemConfig, ExternalApiConfig). The system uses the official OpenAI SDK with tool calls; OpenAI-compatible custom endpoints are supported. Ollama is not used.

## Architecture Design

### Technology Stack

**Backend:**
- Runtime: Node.js 18+
- Framework: Express.js with TypeScript
- Database: PostgreSQL with Prisma ORM
- Authentication: JWT with bcrypt password hashing
- Security: 2FA using TOTP (Time-based One-Time Password)
- Logging: Winston
- Validation: Zod
- Rate Limiting: express-rate-limit

**AI Integration:**
- Primary: OpenAI SDK (cloud or private OpenAI-compatible endpoint)
- Configuration: Stored in `AiConfig` table and editable via backend settings
- Tool calls: `search_products`, `check_order_status`, `create_order`, `add_customer_tag`, `update_customer_tag`, `delete_customer_tag`, `search_knowledge_base` (RAG deferred)
- Context isolation: Each conversation carries only the current customer's info; tags are not exposed unless explicitly listed by a tool

**Database ORM:**
- Prisma Client for type-safe database queries
- Automatic schema synchronization
- Migration management
- Backend configuration tables: `system_configs`, `ai_configs`, `translation_configs`, `external_api_configs`, `integration_configs`

## Database Schema

### Core Tables

#### 1. customers
- **id**: UUID (Primary Key)
- **phone_number**: VARCHAR(15) UNIQUE
- **tags**: JSON (Array of tags)
- **created_at**: TIMESTAMP
- **updated_at**: TIMESTAMP

#### 2. conversations
- **id**: UUID (Primary Key)
- **customer_id**: UUID (Foreign Key → customers.id)
- **messages**: JSON (Array of message objects)
- **context**: JSON (Contextual information)
- **created_at**: TIMESTAMP
- **updated_at**: TIMESTAMP

#### 3. products
- **id**: UUID (Primary Key)
- **sku**: VARCHAR(50) UNIQUE
- **name**: VARCHAR(100)
- **details**: JSON (Product specifications)
- **created_at**: TIMESTAMP
- **updated_at**: TIMESTAMP

#### 4. orders
- **id**: UUID (Primary Key)
- **customer_id**: UUID (Foreign Key → customers.id)
- **product_id**: UUID (Foreign Key → products.id)
- **order_status**: VARCHAR(50)
- **created_at**: TIMESTAMP
- **updated_at**: TIMESTAMP

#### 5. users
- **id**: UUID (Primary Key)
- **email**: VARCHAR(255) UNIQUE
- **password_hash**: VARCHAR(255)
- **role**: VARCHAR(50) (agent, admin)
- **totp_secret**: VARCHAR(255) (Optional)
- **totp_enabled**: BOOLEAN
- **created_at**: TIMESTAMP
- **updated_at**: TIMESTAMP

#### 6. audit_logs
- **id**: UUID (Primary Key)
- **user_id**: UUID (Foreign Key → users.id)
- **action**: VARCHAR(100)
- **resource**: VARCHAR(100)
- **details**: JSON
- **ip_address**: VARCHAR(45)
- **created_at**: TIMESTAMP

#### 7. workflow_templates
- **id**: UUID (Primary Key)
- **name**: VARCHAR(100)
- **description**: TEXT
- **triggers**: JSON (Trigger conditions)
- **actions**: JSON (Actions to execute)
- **is_active**: BOOLEAN
- **created_at**: TIMESTAMP
- **updated_at**: TIMESTAMP

#### 8. tags
- **id**: UUID (Primary Key)
- **name**: VARCHAR(50) UNIQUE
- **color**: VARCHAR(7) (Hex color code)
- **description**: TEXT
- **created_at**: TIMESTAMP
- **updated_at**: TIMESTAMP

## API Routes

### Authentication Routes
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - User login with optional 2FA
- `POST /api/auth/2fa/setup` - Setup 2FA for user
- `POST /api/auth/2fa/verify` - Verify and enable 2FA
- `POST /api/auth/forgot-password` - Request password reset
- `POST /api/auth/reset-password` - Reset password with token

### Conversation Routes (Authenticated)
- `POST /api/conversations` - Create new conversation
- `GET /api/conversations/:id` - Get conversation by ID
- `GET /api/conversations` - List conversations (paginated)

### Message Routes (Authenticated)
- `POST /api/messages` - Send message to customer

### Product Routes (Authenticated)
- `GET /api/products/search` - Search products by SKU or keyword
- `POST /api/products` - Create new product
- `GET /api/products/:id` - Get product by ID

### Order Routes (Authenticated)
- `POST /api/orders` - Create new order
- `GET /api/orders/:id` - Get order by ID
- `GET /api/orders` - List orders (paginated)

### Config Routes (Admin Only)
- `POST /api/config/credentials` - Set OpenAI credentials
- `GET /api/config/credentials` - Get credentials (masked)

## Security Features

### 1. Password Security
- Bcrypt hashing with configurable rounds
- Minimum 8 characters requirement
- No plaintext storage

### 2. Two-Factor Authentication (2FA)
- TOTP-based (RFC 6238)
- QR code generation for easy setup
- Time-window validation (±2 intervals)

### 3. JWT Authentication
- Secure token generation
- Configurable expiration (default 7 days)
- Role-based access control (RBAC)

### 4. Input Validation
- Zod schema validation on all inputs
- SQL injection prevention via Prisma ORM
- XSS protection with proper sanitization

### 5. Rate Limiting
- Configurable rate limits
- Per-IP tracking
- Prevents brute-force attacks

### 6. Audit Logging
- All critical operations logged
- User action tracking
- IP address recording

## Data Flow

### Message Flow
1. Customer sends WhatsApp message
2. Message received via Meta API webhook
3. System creates/updates conversation record
4. AI processes message (Ollama or OpenAI)
5. Response generated with context
6. Reply sent via Meta API
7. Conversation updated with full history

### Order Creation Flow
1. Agent reviews conversation
2. Identifies product from discussion
3. Creates order via API
4. Order linked to customer and product
5. Order status tracked through lifecycle

## Internationalization (i18n)

### Supported Languages
- English (en)
- Chinese (zh)
- Spanish (es)
- Arabic (ar)

### Structure
- Locale files organized by language
- Namespaces: common, errors, validation
- All user-facing text externalized
- No hardcoded strings in code

## Environment Configuration

### Required Variables
- `DATABASE_URL`: PostgreSQL connection string
- `JWT_SECRET`: Secret key for JWT signing
- `OLLAMA_API_URL`: Ollama service endpoint

### Optional Variables
- `OPENAI_API_KEY`: For cloud AI fallback
- `EMAIL_PROVIDER`: Email service configuration
- `STORAGE_TYPE`: File storage (local/s3)
- `META_ACCESS_TOKEN`: WhatsApp Business API token

## Deployment Considerations

### Database
- PostgreSQL 14+ required
- Automatic schema sync on startup
- Migration files tracked in version control

### File Storage
- Local filesystem for development
- S3-compatible storage for production
- Container volumes for persistence

### Scaling
- Stateless API design
- Horizontal scaling supported
- Database connection pooling
- Rate limiting per instance

## Monitoring and Debugging

### Logging
- Winston logger with multiple transports
- Console output (development)
- File output (error.log, combined.log)
- Configurable log levels

### Debug Mode
- Environment variable: `DEBUG_MODE=true`
- Detailed request/response logging
- SQL query logging via Prisma

### Audit Trail
- All user actions recorded
- Timestamps and IP addresses
- Searchable audit log

## Next Steps

This architecture document covers Phase 1: System Design and Architecture Setup. The following phases will implement:

1. **Core System Development**
   - WhatsApp Business API integration
   - Real-time message handling
   - AI service integration

2. **Unified Real-time Inbox**
   - WebSocket for real-time updates
   - Multi-agent dashboard
   - Message routing

3. **AI Integration**
   - Ollama service connection
   - RAG knowledge base
   - Multi-language support
   - Speech-to-text integration

4. **Workflow Automation**
   - Rule-based triggers
   - Automated responses
   - Tag management
   - Follow-up scheduling

5. **Testing and Deployment**
   - Comprehensive test suite
   - CI/CD pipeline
   - Production deployment
   - Performance optimization
