#!/bin/bash

# WhatsApp AI Customer Service System - Setup Script

echo "==================================="
echo "WhatsApp AI Customer Service Setup"
echo "==================================="
echo ""

# Check Node.js version
echo "Checking Node.js version..."
NODE_VERSION=$(node -v 2>/dev/null | cut -d 'v' -f 2 | cut -d '.' -f 1)

if [ -z "$NODE_VERSION" ] || [ "$NODE_VERSION" -lt 18 ]; then
    echo "❌ Error: Node.js 18 or higher is required"
    echo "Please install Node.js from https://nodejs.org/"
    exit 1
fi
echo "✅ Node.js version: $(node -v)"

# Check if PostgreSQL is accessible
echo ""
echo "Checking PostgreSQL connection..."
if command -v psql &> /dev/null; then
    echo "✅ PostgreSQL client found"
else
    echo "⚠️  PostgreSQL client not found. Make sure PostgreSQL is installed."
fi

# Install dependencies
echo ""
echo "Installing dependencies..."
npm install
if [ $? -ne 0 ]; then
    echo "❌ Failed to install dependencies"
    exit 1
fi
echo "✅ Dependencies installed"

# Setup environment file
echo ""
if [ ! -f .env ]; then
    echo "Creating .env file from template..."
    cp .env.example .env
    echo "✅ .env file created"
    echo "⚠️  Please edit .env file with your configuration"
else
    echo "✅ .env file already exists"
fi

# Generate Prisma client
echo ""
echo "Generating Prisma client..."
npm run db:generate
if [ $? -ne 0 ]; then
    echo "❌ Failed to generate Prisma client"
    exit 1
fi
echo "✅ Prisma client generated"

# Check if DATABASE_URL is set
echo ""
if grep -q "DATABASE_URL=postgresql://" .env; then
    echo "Setting up database..."
    read -p "Do you want to push the schema to the database now? (y/n) " -n 1 -r
    echo ""
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        npm run db:push
        if [ $? -eq 0 ]; then
            echo "✅ Database schema pushed successfully"
        else
            echo "⚠️  Failed to push database schema. Please check your DATABASE_URL"
        fi
    else
        echo "⚠️  Remember to run 'npm run db:push' to set up the database"
    fi
else
    echo "⚠️  DATABASE_URL not configured in .env"
fi

# Create logs directory
echo ""
echo "Creating logs directory..."
mkdir -p logs
echo "✅ Logs directory created"

# Create uploads directory
echo "Creating uploads directory..."
mkdir -p uploads
echo "✅ Uploads directory created"

echo ""
echo "==================================="
echo "✅ Setup completed successfully!"
echo "==================================="
echo ""
echo "Next steps:"
echo "1. Edit .env file with your configuration"
echo "2. Make sure PostgreSQL is running"
echo "3. Run 'npm run db:push' to set up the database"
echo "4. Run 'npm run dev' to start the development server"
echo "5. Run 'npm test' to verify the installation"
echo ""
echo "For production deployment:"
echo "- Run 'npm run build' to compile TypeScript"
echo "- Run 'npm start' to start the production server"
echo "- Or use 'docker-compose up' for containerized deployment"
echo ""
