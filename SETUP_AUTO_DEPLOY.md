# Setup Automatic Deployment to EC2

## Overview

Automatic deployment will:
- ✅ Deploy on every push to `main` branch
- ✅ Pull latest code on EC2
- ✅ Install dependencies
- ✅ Restart PM2 automatically
- ✅ Show deployment logs

---

## Setup Steps

### 1. Initialize Git Repository (if not done)

```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Initialize git (if needed)
git init

# Add all files
git add .

# Create initial commit
git commit -m "Initial commit with content reporting system"
```

### 2. Create GitHub Repository

1. Go to https://github.com/new
2. Create a new repository named `manim-backend`
3. **Do NOT** initialize with README (we already have code)
4. Click "Create repository"

### 3. Push Code to GitHub

```bash
# Add GitHub as remote
git remote add origin https://github.com/YOUR_USERNAME/manim-backend.git

# Push code
git branch -M main
git push -u origin main
```

### 4. Setup EC2 for Git Access

SSH into your EC2 and set up the repository:

```bash
# SSH into EC2
ssh -i manimotion.pem ubuntu@47.129.34.212

# Navigate to backend directory
cd /home/ubuntu

# Backup current backend
mv manim-backend manim-backend-backup-$(date +%s)

# Clone from GitHub
git clone https://github.com/YOUR_USERNAME/manim-backend.git

# Enter directory
cd manim-backend

# Install dependencies
npm install --production

# Copy .env file from backup
cp ../manim-backend-backup-*/. env .env

# Start with PM2
pm2 restart manim-backend || pm2 start src/server.js --name manim-backend
pm2 save
pm2 startup
```

### 5. Add GitHub Secrets

Go to your GitHub repository → Settings → Secrets and variables → Actions → New repository secret

Add these 3 secrets:

#### Secret 1: EC2_HOST
- **Name:** `EC2_HOST`
- **Value:** `47.129.34.212` (your EC2 IP) or `manim.speech-to-resume.com`

#### Secret 2: EC2_USERNAME
- **Name:** `EC2_USERNAME`
- **Value:** `ubuntu`

#### Secret 3: EC2_SSH_KEY
- **Name:** `EC2_SSH_KEY`
- **Value:** Your SSH private key content

To get your SSH key content:
```bash
cat ~/path/to/manimotion.pem
```

Copy the ENTIRE content including:
```
-----BEGIN RSA PRIVATE KEY-----
... (all the content)
-----END RSA PRIVATE KEY-----
```

Paste this into the EC2_SSH_KEY secret.

---

## Testing Automatic Deployment

### Test 1: Make a Small Change

```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Make a small change
echo "# Auto-deploy test" >> README.md

# Commit and push
git add .
git commit -m "Test auto-deploy"
git push origin main
```

### Test 2: Watch GitHub Actions

1. Go to your GitHub repository
2. Click on "Actions" tab
3. You should see the "Deploy to EC2" workflow running
4. Click on it to see real-time logs
5. Wait for it to complete (usually 30-60 seconds)

### Test 3: Verify on EC2

```bash
# SSH into EC2
ssh -i manimotion.pem ubuntu@47.129.34.212

# Check PM2 status
pm2 status

# Check logs
pm2 logs manim-backend --lines 50

# Verify latest commit
cd /home/ubuntu/manim-backend
git log -1
```

---

## How It Works

1. **You push code** to GitHub main branch
2. **GitHub Actions triggers** automatically
3. **Workflow connects** to EC2 via SSH
4. **Pulls latest code** from GitHub
5. **Installs dependencies** if package.json changed
6. **Restarts PM2** to apply changes
7. **Shows logs** to confirm success

---

## Deployment Workflow

```mermaid
┌─────────────┐
│  Your Code  │
└──────┬──────┘
       │ git push
       ▼
┌─────────────┐
│   GitHub    │
└──────┬──────┘
       │ triggers
       ▼
┌─────────────┐
│GitHub Actions│
└──────┬──────┘
       │ SSH
       ▼
┌─────────────┐
│  EC2 Server │
│   - git pull│
│   - npm i   │
│   - pm2 restart│
└─────────────┘
```

---

## Advantages

✅ **No manual deployment** - Just push and it deploys
✅ **Version control** - All changes tracked in Git
✅ **Rollback easy** - Revert commit if needed
✅ **Team collaboration** - Multiple developers can deploy
✅ **Deployment history** - See every deployment in GitHub Actions
✅ **Automatic logs** - See deployment status in GitHub

---

## Managing Deployments

### Deploy Manually

If you want to trigger deployment without pushing code:

1. Go to GitHub → Actions
2. Click "Deploy to EC2" workflow
3. Click "Run workflow" button
4. Select branch (main)
5. Click "Run workflow"

### Rollback to Previous Version

```bash
# SSH into EC2
ssh -i manimotion.pem ubuntu@47.129.34.212
cd /home/ubuntu/manim-backend

# See commit history
git log --oneline -10

# Rollback to specific commit
git checkout COMMIT_HASH

# Restart PM2
pm2 restart manim-backend
```

### Skip Deployment

If you don't want a commit to trigger deployment, add `[skip ci]` to commit message:

```bash
git commit -m "Update README [skip ci]"
```

---

## Troubleshooting

### Issue 1: Deployment fails with "Permission denied"

**Solution:** Check EC2_SSH_KEY secret is correct and includes full key

### Issue 2: "git pull" fails

**Solution:**
```bash
# SSH into EC2
cd /home/ubuntu/manim-backend
git reset --hard origin/main
```

### Issue 3: PM2 restart fails

**Solution:**
```bash
# SSH into EC2
pm2 delete manim-backend
pm2 start src/server.js --name manim-backend
pm2 save
```

### Issue 4: Dependencies not updating

**Solution:** Force npm install:
```bash
# SSH into EC2
cd /home/ubuntu/manim-backend
rm -rf node_modules package-lock.json
npm install --production
pm2 restart manim-backend
```

---

## Best Practices

### 1. Use Environment Variables

Never commit `.env` file. Keep it only on EC2:

```bash
# Add to .gitignore
echo ".env" >> .gitignore
git add .gitignore
git commit -m "Ignore .env file"
```

### 2. Test Locally First

Before pushing, test your changes locally:

```bash
cd manim-backend
npm start
# Test endpoints
curl http://localhost:3000/health
```

### 3. Use Feature Branches

For major changes:

```bash
# Create feature branch
git checkout -b feature/new-api-endpoint

# Make changes and commit
git add .
git commit -m "Add new API endpoint"

# Push to GitHub (won't auto-deploy)
git push origin feature/new-api-endpoint

# Create Pull Request on GitHub
# After review, merge to main (this will auto-deploy)
```

### 4. Monitor Deployments

After each deployment:
- Check GitHub Actions logs
- Verify EC2 logs: `pm2 logs manim-backend`
- Test critical endpoints
- Monitor error rates

---

## Advanced: Deploy to Multiple Environments

If you want staging + production:

### Option 1: Branch-based

```yaml
# .github/workflows/deploy.yml
on:
  push:
    branches:
      - main      # production
      - staging   # staging environment
```

### Option 2: Environment Secrets

Set up different secrets:
- `EC2_HOST_PROD`
- `EC2_HOST_STAGING`

Use based on branch in workflow.

---

## Cost

**GitHub Actions:**
- Free for public repositories
- Free for private repositories (2,000 minutes/month)
- Each deployment takes ~30 seconds
- ~240 deployments per month within free tier

**Total Cost:** $0 (within free limits)

---

## Alternative: Manual Deployment Script

If you prefer not to use GitHub Actions, create a local deploy script:

```bash
# deploy.sh
#!/bin/bash

echo "🚀 Deploying to EC2..."

# Commit and push
git add .
git commit -m "$1"
git push origin main

# Deploy to EC2
ssh -i manimotion.pem ubuntu@47.129.34.212 << 'EOF'
cd /home/ubuntu/manim-backend
git pull origin main
npm install --production
pm2 restart manim-backend
pm2 logs manim-backend --lines 20 --nostream
EOF

echo "✅ Deployment complete!"
```

Usage:
```bash
chmod +x deploy.sh
./deploy.sh "Add content reporting feature"
```

---

## Summary

### Setup Time: 10 minutes

1. ✅ Create GitHub repository
2. ✅ Push code to GitHub
3. ✅ Setup EC2 with Git
4. ✅ Add GitHub secrets
5. ✅ Test deployment

### After Setup:

```bash
# Just push and it auto-deploys!
git add .
git commit -m "Your changes"
git push origin main

# ✨ Magic happens
# GitHub Actions → EC2 → PM2 restart → Done!
```

---

## Next Steps

1. **Follow steps above** to set up auto-deployment
2. **Test with small change**
3. **Monitor first deployment** in GitHub Actions
4. **Enjoy automatic deployments!** 🎉

**Questions?** Check GitHub Actions logs or PM2 logs for any issues.
