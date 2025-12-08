#!/bin/bash

# Simple deployment script for manim-backend
# Usage: ./deploy.sh "Your commit message"

set -e  # Exit on error

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Configuration
EC2_HOST="47.129.34.212"
EC2_USER="ubuntu"
SSH_KEY="manimotion.pem"  # Adjust path if needed
REMOTE_DIR="/home/ubuntu/manim-backend"

echo -e "${BLUE}🚀 Starting deployment...${NC}\n"

# Check if commit message provided
if [ -z "$1" ]; then
    echo -e "${RED}❌ Error: Please provide a commit message${NC}"
    echo "Usage: ./deploy.sh \"Your commit message\""
    exit 1
fi

COMMIT_MESSAGE="$1"

# Step 1: Git operations (local)
echo -e "${BLUE}📝 Committing changes locally...${NC}"
git add .
git commit -m "$COMMIT_MESSAGE" || echo "No changes to commit"

echo -e "${BLUE}📤 Pushing to GitHub...${NC}"
git push origin main || git push origin master

# Step 2: Deploy to EC2
echo -e "\n${BLUE}🌐 Deploying to EC2...${NC}"

ssh -i "$SSH_KEY" "$EC2_USER@$EC2_HOST" << 'ENDSSH'
    set -e

    echo "📂 Navigating to project directory..."
    cd /home/ubuntu/manim-backend

    echo "🔄 Pulling latest changes from GitHub..."
    git pull

    echo "📦 Installing/updating dependencies..."
    npm install --production

    echo "🔄 Restarting PM2..."
    pm2 restart manim-backend || pm2 start src/server.js --name manim-backend

    echo "💾 Saving PM2 configuration..."
    pm2 save

    echo ""
    echo "📊 Current PM2 status:"
    pm2 status

    echo ""
    echo "📋 Recent logs:"
    pm2 logs manim-backend --lines 20 --nostream
ENDSSH

# Step 3: Verify deployment
echo -e "\n${BLUE}✅ Verifying deployment...${NC}"

sleep 2  # Give server time to restart

HEALTH_CHECK=$(curl -s https://manim.speech-to-resume.com/health || echo "")

if [[ $HEALTH_CHECK == *"healthy"* ]]; then
    echo -e "${GREEN}✅ Deployment successful!${NC}"
    echo -e "${GREEN}🌐 Backend is healthy and running${NC}"
    echo -e "${GREEN}📊 Health check: https://manim.speech-to-resume.com/health${NC}"
else
    echo -e "${RED}⚠️  Deployment completed but health check failed${NC}"
    echo "Please check PM2 logs manually"
fi

echo -e "\n${GREEN}🎉 Deployment complete!${NC}"
echo ""
echo "📊 Useful commands:"
echo "  ssh -i $SSH_KEY $EC2_USER@$EC2_HOST"
echo "  ssh -i $SSH_KEY $EC2_USER@$EC2_HOST 'pm2 logs manim-backend'"
echo "  curl https://manim.speech-to-resume.com/health"
echo ""
