# Deploy Backend - Quick Guide

Since you already have Git setup on EC2 with username/password authentication, deployment is super simple!

## 🚀 Deploy Right Now (One Command)

```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Deploy everything!
./deploy.sh "Deploy content reporting and subscription fixes"
```

That's it! The script will:
1. ✅ Commit your local changes
2. ✅ Push to GitHub
3. ✅ SSH into EC2
4. ✅ Pull latest code (uses your saved credentials)
5. ✅ Install dependencies
6. ✅ Restart PM2
7. ✅ Verify health check

---

## What Gets Deployed

### Backend Changes:
- ✅ `src/routes/reports.js` - Content reporting API
- ✅ `src/routes/plans.js` - Fixed subscription status & cancel endpoints
- ✅ `src/server.js` - Added reports route

### Features:
- ✅ Content reporting system (Google Play compliance)
- ✅ Fixed subscription status errors
- ✅ Fixed cancel subscription errors

---

## After Deployment

### Verify It Works:

```bash
# Check backend health
curl https://manim.speech-to-resume.com/health

# Check PM2 logs (from your computer)
ssh -i manimotion.pem ubuntu@47.129.34.212 'pm2 logs manim-backend --lines 50'
```

### Test New Features:

1. **Subscription Status:**
   ```bash
   curl https://manim.speech-to-resume.com/api/plans/subscription/status \
     -H "Authorization: Bearer YOUR_JWT"
   ```

2. **Content Reporting:**
   ```bash
   curl -X POST https://manim.speech-to-resume.com/api/reports \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer YOUR_JWT" \
     -d '{
       "contentType": "message",
       "reason": "offensive",
       "details": "Test report"
     }'
   ```

---

## Future Deployments

Every time you make changes:

```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Make your code changes...

# Deploy with one command!
./deploy.sh "Your commit message here"
```

Examples:
```bash
./deploy.sh "Add new API endpoint"
./deploy.sh "Fix bug in reports"
./deploy.sh "Update subscription logic"
```

---

## Troubleshooting

### If deploy script can't find SSH key:

```bash
# Edit deploy.sh line 17 with full path:
SSH_KEY="/path/to/your/manimotion.pem"
```

### If git pull asks for credentials on EC2:

EC2 should already have your GitHub credentials cached since you mentioned you're using username/password. The `git pull` command will use those automatically.

### If PM2 restart fails:

```bash
ssh -i manimotion.pem ubuntu@47.129.34.212
cd /home/ubuntu/manim-backend
pm2 restart manim-backend
pm2 logs manim-backend
```

---

## What's Next

1. **Deploy backend now** → `./deploy.sh "message"`
2. **Build mobile app** with content reporting feature
3. **Test end-to-end** → Report button should work
4. **Take screenshots** for Google Play
5. **Resubmit to Google Play** with compliance documentation

---

## Quick Reference

```bash
# Deploy
./deploy.sh "message"

# Check logs
ssh -i manimotion.pem ubuntu@47.129.34.212 'pm2 logs manim-backend'

# Check health
curl https://manim.speech-to-resume.com/health

# SSH into EC2
ssh -i manimotion.pem ubuntu@47.129.34.212
```

Ready to deploy? Just run: `./deploy.sh "Deploy content reporting system"` 🚀
