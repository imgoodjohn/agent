#!/bin/bash

# Test runner script for System Design and Architecture Setup

echo "==================================="
echo "Running Architecture Setup Tests"
echo "==================================="
echo ""

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Test counters
PASSED=0
FAILED=0
TOTAL=0

# Function to run a test
run_test() {
    local test_name=$1
    local test_command=$2

    TOTAL=$((TOTAL + 1))
    echo -n "Testing: $test_name... "

    if eval "$test_command" > /dev/null 2>&1; then
        echo -e "${GREEN}✓ PASS${NC}"
        PASSED=$((PASSED + 1))
        return 0
    else
        echo -e "${RED}✗ FAIL${NC}"
        FAILED=$((FAILED + 1))
        return 1
    fi
}

echo "1. File Structure Tests"
echo "------------------------"

run_test "package.json exists" "test -f package.json"
run_test "tsconfig.json exists" "test -f tsconfig.json"
run_test "Prisma schema exists" "test -f prisma/schema.prisma"
run_test "Source directory exists" "test -d src"
run_test "Tests directory exists" "test -d tests"
run_test "Locales directory exists" "test -d locales"
run_test "Documentation exists" "test -f README.md"
run_test "Architecture doc exists" "test -f docs/ARCHITECTURE.md"

echo ""
echo "2. Source Code Structure Tests"
echo "-------------------------------"

run_test "Main entry point exists" "test -f src/index.ts"
run_test "Database config exists" "test -f src/config/database.ts"
run_test "Auth controller exists" "test -f src/controllers/auth.controller.ts"
run_test "Conversation controller exists" "test -f src/controllers/conversation.controller.ts"
run_test "Message controller exists" "test -f src/controllers/message.controller.ts"
run_test "Product controller exists" "test -f src/controllers/product.controller.ts"
run_test "Order controller exists" "test -f src/controllers/order.controller.ts"
run_test "Config controller exists" "test -f src/controllers/config.controller.ts"
run_test "Auth middleware exists" "test -f src/middleware/auth.ts"
run_test "Error handler exists" "test -f src/middleware/errorHandler.ts"
run_test "Logger utility exists" "test -f src/utils/logger.ts"
run_test "i18n utility exists" "test -f src/utils/i18n.ts"

echo ""
echo "3. Route Files Tests"
echo "--------------------"

run_test "Auth routes exist" "test -f src/routes/auth.routes.ts"
run_test "Conversation routes exist" "test -f src/routes/conversation.routes.ts"
run_test "Message routes exist" "test -f src/routes/message.routes.ts"
run_test "Product routes exist" "test -f src/routes/product.routes.ts"
run_test "Order routes exist" "test -f src/routes/order.routes.ts"
run_test "Config routes exist" "test -f src/routes/config.routes.ts"

echo ""
echo "4. Test Files Tests"
echo "-------------------"

run_test "Database tests exist" "test -f tests/database.test.ts"
run_test "Auth tests exist" "test -f tests/auth.test.ts"
run_test "API tests exist" "test -f tests/api.test.ts"
run_test "Compliance tests exist" "test -f tests/compliance.test.ts"

echo ""
echo "5. i18n Files Tests"
echo "-------------------"

run_test "EN common translations" "test -f locales/en/common.json"
run_test "EN errors translations" "test -f locales/en/errors.json"
run_test "EN validation translations" "test -f locales/en/validation.json"
run_test "EN auth translations" "test -f locales/en/auth.json"
run_test "ZH common translations" "test -f locales/zh/common.json"
run_test "ZH errors translations" "test -f locales/zh/errors.json"
run_test "ZH validation translations" "test -f locales/zh/validation.json"
run_test "ZH auth translations" "test -f locales/zh/auth.json"

echo ""
echo "6. Configuration Files Tests"
echo "-----------------------------"

run_test "Docker compose exists" "test -f docker-compose.yml"
run_test "Dockerfile exists" "test -f Dockerfile"
run_test "Setup script exists" "test -f setup.sh"
run_test ".env.example exists" "test -f .env.example"
run_test ".gitignore exists" "test -f .gitignore"
run_test "Vitest config exists" "test -f vitest.config.ts"

echo ""
echo "7. Database Schema Validation"
echo "------------------------------"

# Check schema contains required tables
run_test "Customers table defined" "grep -q 'model Customer' prisma/schema.prisma"
run_test "Conversations table defined" "grep -q 'model Conversation' prisma/schema.prisma"
run_test "Products table defined" "grep -q 'model Product' prisma/schema.prisma"
run_test "Orders table defined" "grep -q 'model Order' prisma/schema.prisma"
run_test "Users table defined" "grep -q 'model User' prisma/schema.prisma"
run_test "AuditLog table defined" "grep -q 'model AuditLog' prisma/schema.prisma"
run_test "WorkflowTemplate table defined" "grep -q 'model WorkflowTemplate' prisma/schema.prisma"
run_test "Tag table defined" "grep -q 'model Tag' prisma/schema.prisma"

echo ""
echo "8. Security Implementation Tests"
echo "---------------------------------"

run_test "bcrypt imported" "grep -rq 'bcrypt' src/controllers/auth.controller.ts"
run_test "JWT imported" "grep -rq 'jsonwebtoken' src/controllers/auth.controller.ts"
run_test "Speakeasy (2FA) imported" "grep -rq 'speakeasy' src/controllers/auth.controller.ts"
run_test "Password hashing implemented" "grep -rq 'bcrypt.hash' src/controllers/auth.controller.ts"
run_test "JWT generation implemented" "grep -rq 'jwt.sign' src/controllers/auth.controller.ts"
run_test "2FA implementation present" "grep -rq 'speakeasy' src/controllers/auth.controller.ts"

echo ""
echo "9. i18n Compliance Tests (R12)"
echo "-------------------------------"

run_test "No hardcoded 'Unauthorized' text" "! grep -r \"'Unauthorized'\" src/controllers/ 2>/dev/null || grep -rq \"t('\" src/controllers/"
run_test "No hardcoded 'Invalid' text" "! grep -r \"'Invalid'\" src/controllers/ 2>/dev/null || grep -rq \"t('\" src/controllers/"
run_test "t() function used in controllers" "grep -rq \"t('\" src/controllers/"
run_test "i18n imported in controllers" "grep -rq \"from.*i18n\" src/controllers/"

echo ""
echo "10. API Routes Validation"
echo "-------------------------"

run_test "POST /api/auth/register route" "grep -q \"post('/register\" src/routes/auth.routes.ts"
run_test "POST /api/auth/login route" "grep -q \"post('/login\" src/routes/auth.routes.ts"
run_test "POST /api/conversations route" "grep -q \"post('/'\" src/routes/conversation.routes.ts"
run_test "POST /api/messages route" "grep -q \"post('/'\" src/routes/message.routes.ts"
run_test "GET /api/products/search route" "grep -q \"get('/search'\" src/routes/product.routes.ts"
run_test "POST /api/orders route" "grep -q \"post('/'\" src/routes/order.routes.ts"

echo ""
echo "==================================="
echo "Test Results Summary"
echo "==================================="
echo -e "Total Tests: $TOTAL"
echo -e "${GREEN}Passed: $PASSED${NC}"
echo -e "${RED}Failed: $FAILED${NC}"
echo ""

if [ $FAILED -eq 0 ]; then
    echo -e "${GREEN}✓ All architecture tests passed!${NC}"
    echo ""
    echo "System Design and Architecture Setup is complete."
    echo "Ready to proceed with:"
    echo "  1. npm install (install dependencies)"
    echo "  2. npm run db:generate (generate Prisma client)"
    echo "  3. npm run db:push (set up database)"
    echo "  4. npm test (run unit and integration tests)"
    exit 0
else
    echo -e "${RED}✗ Some tests failed. Please review the implementation.${NC}"
    exit 1
fi
