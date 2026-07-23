# WhatsApp AI Customer Service System

A comprehensive, privacy-focused WhatsApp AI customer service system built with Ollama for local AI processing.

## Features

- 🔐 **Secure Authentication**: JWT-based auth with bcrypt password hashing and 2FA support
- 💬 **Conversation Management**: Real-time message handling and context tracking
- 🤖 **AI Integration**: Ollama (local) and OpenAI (cloud) support
- 📦 **Order Management**: Complete order lifecycle tracking
- 🏷️ **Smart Tagging**: Automated customer and conversation tagging
- 🌍 **Internationalization**: Support for multiple languages (EN, ZH, ES, AR)
- 📊 **Audit Logging**: Comprehensive activity tracking
- 🔄 **Workflow Automation**: Rule-based triggers and actions

## Tech Stack

- **Backend**: Node.js, TypeScript, Express.js
- **Database**: PostgreSQL with Prisma ORM
- **AI**: Ollama (local), OpenAI API (optional)
- **Authentication**: JWT, bcrypt, TOTP (2FA)
- **Testing**: Vitest, Supertest
- **Logging**: Winston

## Prerequisites

- Node.js 18 or higher
- PostgreSQL 14 or higher
- Ollama (for local AI processing)

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd whatsapp-ai-customer-service
```

2. Install dependencies:
```bash
npm install
```

3. Set up environment variables:
```bash
cp .env.example .env
# Edit .env with your configuration
```

4. Set up the database:
```bash
# Generate Prisma client
npm run db:generate

# Push schema to database
npm run db:push

# Or run migrations
npm run db:migrate
```

## Configuration

### Database
Update the `DATABASE_URL` in `.env`:
```
DATABASE_URL=postgresql://username:password@localhost:5432/whatsapp_ai_service
```

### JWT Secret
Set a strong secret for JWT tokens:
```
JWT_SECRET=your-super-secret-jwt-key-change-this-in-production
```

### Ollama Configuration
```
OLLAMA_API_URL=http://localhost:11434
OLLAMA_MODEL=llama3.1:8b
```

### Optional: OpenAI Configuration
```
OPENAI_API_KEY=sk-your-api-key
OPENAI_MODEL=gpt-4
```

## Running the Application

### Development Mode
```bash
npm run dev
```

### Production Mode
```bash
npm run build
npm start
```

### Running Tests
```bash
# Run all tests
npm test

# Run tests with coverage
npm run test:coverage

# Watch mode
npm run test:watch
```

## API Documentation

### Authentication Endpoints

#### Register User
```http
POST /api/auth/register
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "SecurePassword123!",
  "role": "agent"
}
```

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "SecurePassword123!",
  "totpToken": "123456"
}
```

#### Setup 2FA
```http
POST /api/auth/2fa/setup
Authorization: Bearer <token>
```

### Conversation Endpoints

#### Create Conversation
```http
POST /api/conversations
Authorization: Bearer <token>
Content-Type: application/json

{
  "customerId": "uuid",
  "messages": [],
  "context": {}
}
```

#### Get Conversation
```http
GET /api/conversations/:id
Authorization: Bearer <token>
```

#### List Conversations
```http
GET /api/conversations?page=1&limit=20
Authorization: Bearer <token>
```

### Message Endpoints

#### Send Message
```http
POST /api/messages
Authorization: Bearer <token>
Content-Type: application/json

{
  "conversationId": "uuid",
  "content": "Hello!",
  "sender": "agent",
  "tags": ["inquiry"]
}
```

### Product Endpoints

#### Create Product
```http
POST /api/products
Authorization: Bearer <token>
Content-Type: application/json

{
  "sku": "PROD-001",
  "name": "Product Name",
  "details": {}
}
```

#### Search Products
```http
GET /api/products/search?query=keyword
Authorization: Bearer <token>
```

### Order Endpoints

#### Create Order
```http
POST /api/orders
Authorization: Bearer <token>
Content-Type: application/json

{
  "customerId": "uuid",
  "productId": "uuid",
  "orderStatus": "pending"
}
```

#### List Orders
```http
GET /api/orders?page=1&limit=20
Authorization: Bearer <token>
```

## Database Schema

See [ARCHITECTURE.md](docs/ARCHITECTURE.md) for detailed database schema information.

## Security Features

- **Password Hashing**: bcrypt with configurable rounds
- **JWT Authentication**: Secure token-based authentication
- **2FA Support**: TOTP-based two-factor authentication
- **Input Validation**: Zod schema validation on all inputs
- **SQL Injection Protection**: Prisma ORM parameterized queries
- **Rate Limiting**: Configurable rate limits per IP
- **Audit Logging**: All critical operations logged

## Internationalization

The system supports multiple languages. All text is externalized to JSON files in the `locales/` directory:

- `locales/en/` - English
- `locales/zh/` - Chinese
- `locales/es/` - Spanish
- `locales/ar/` - Arabic

## Development

### Project Structure
```
├── prisma/
│   └── schema.prisma          # Database schema
├── src/
│   ├── config/                # Configuration files
│   ├── controllers/           # Route controllers
│   ├── middleware/            # Express middleware
│   ├── routes/                # API routes
│   ├── utils/                 # Utility functions
│   └── index.ts               # Application entry point
├── tests/                     # Test files
├── locales/                   # i18n translations
└── docs/                      # Documentation
```

### Code Style
- TypeScript strict mode enabled
- ESLint for linting
- Prettier for formatting

## Testing

The project includes comprehensive tests:
- Database schema validation
- API endpoint tests
- Authentication flow tests
- Input validation tests

Run tests with:
```bash
npm test
```

## Deployment

See [ARCHITECTURE.md](docs/ARCHITECTURE.md) for deployment considerations including:
- Database setup
- File storage configuration
- Environment variables
- Scaling strategies

## License

MIT

## Support

For issues and questions, please open an issue on the GitHub repository.
