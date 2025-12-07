# App Runner Deployment Checklist

## Ready to Deploy! ✅

Your backend is configured and ready. Follow these steps:

### 1️⃣ Push to GitHub (5 minutes)

```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Create .gitignore
cat > .gitignore << 'EOF'
node_modules/
.env
npm-debug.log
.DS_Store
EOF

# Initialize and commit
git init
git add .
git commit -m "Initial commit - ready for App Runner"

# Create repo on GitHub: https://github.com/new
# Name it: manim-backend

# Push (replace YOUR_USERNAME with your GitHub username)
git remote add origin https://github.com/YOUR_USERNAME/manim-backend.git
git branch -M main
git push -u origin main
```

### 2️⃣ Deploy to App Runner (10 minutes)

1. **Go to**: https://console.aws.amazon.com/apprunner/
2. **Click**: "Create service"
3. **Connect to GitHub**:
   - Authorize AWS App Runner
   - Select repository: `manim-backend`
   - Branch: `main`
4. **Configure**:
   - Port: `3000`
   - CPU: 1 vCPU
   - Memory: 2 GB
5. **Add Environment Variables** (copy from `.env` file):

   Click "Add environment variable" for each:
   ```
   PORT=3000
   NODE_ENV=production
   DB_HOST=database-2.c25ge2w2ecs3.us-east-1.rds.amazonaws.com
   DB_PORT=5432
   DB_NAME=postgres
   DB_USER=postgres
   DB_PASSWORD=1xnoWV4BaavZ5p4A3Nf1
   JWT_SECRET=4Hk1TF5yc1o1DMWv1E8q2xgVHW1KXrmjRT6dCE0KUd0=
   GOOGLE_CLIENT_ID=132129318418-97cf6otdii3p3tvpvddo03slhb9h0aj4.apps.googleusercontent.com
   LAMBDA_API_URL=https://k9hc2eqkx9.execute-api.us-east-1.amazonaws.com/prod/generate
   ANDROID_PACKAGE_NAME=com.manim.mobile
   GP_SUB_PRO_ID=6qlzwmzm
   EXPO_PUBLIC_ANDROID_SUB_PRO_ID=6qlzwmzm
   GOOGLE_SERVICE_ACCOUNT_EMAIL=play-billing-verification@manimai-e54d2.iam.gserviceaccount.com
   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY=nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC766Vy+asTOI3v\nYBTqMWvM4FxvIUb/hasCXWen+fEu2yYFt9TJhs3bZHt3h6uf6wHG7OeTwy9J8IPe\nrZ/6tWpkK62uSaknjG/VsAO38BnisLVht7nUqivipFl0g8Pl8Q9VIsMxNSnFJE/n\n0UPb5HwH6CD+x7STLaFgnCOykZO+NgK9cbNmemanN+hqAW8eIeKy8eGiSonFaZtN\nBd5Kr1PdfKPR8ludybYAzEfx8Hg1AkYj1smRifeeSTfjuN+MK6Tuyt9mesTcLGBF\nG5akKDFnbEAkABOlSVKB1uoY8uCuNFbtgMZ/XtWp5497SR6k6RYplcpJD0jqaDG0\nC6h9YeOrAgMBAAECggEACpKHFBeUad6FK1Uwmz2dKIFSgftEmmY24q+szMHRl8bD\nKVz+m9K5n/qG8O8d/aXD/rqTJSuJuUAbhmDzS31Ll1SKKKOPrW0Hv7IJS4U2sTVe\nE9M5biVsYz7G1gWYKGAhcjM9+XWmiQ2L10/dLWP56TUq+6dY2YaE+g5ex18yvJrT\nJ9SWAUDkQYGJ+8hs945u7Puzq4pmwWnlYBQc04ejW+Z/rnl7t97qCWTy9v+GyW1o\n6JOust+lqXfe75OA4wpu4MTTsJ6psZVR2fklkpIQa2tcYCdNaPRTlL1IkpDXOX6k\nDmGd+20v8xmtLz7IH94VypoJk/W0W89stKEdxt7s8QKBgQDrZASeKjf5XofpzNB2\nZs9hfGPJ0UTWscVpVNe9zpKYfUxsvEuwqISPLGh8Mhy7tE2r8gs7D6Gf+gafRorJ\nyZfGydUg2FgKdfFuuioFCQquRHnvt6RFG493GvL1RahOzEWwjlK6onSowoRn5Dxw\neKlhp8DfHuMBsTN6gzdQ9ZqWEQKBgQDMX6TuVlaN6rLgcAvkTDCYg1nevbVeKUeP\njr/pT9FLr5mM87q4VW/mZZeoLSk98lgG8hQmFDW/sLT2iY5XEiwWaU0AYTeHXwBj\nxYQWHUEzWqxlsGcc3AU1VOc9V8dzGCH2h1V1Q3W74KhZ1DiHPwsQr1zcB2crJPmN\nVzzAkR+x+wKBgQCHVvV0vw952IlKuxEs0oXwJiX11tW+n23C1x5IKqqM9JXpewYF\n5454B2934RQ2ND/oWf1tEtq58Xa3Q0bvKHKUwF1DSkCsmw2avX0FciJq+kIluy++\n8E63i44fydIwpDB5iAs29csfcN/SIB9EB4xT8rDpWIfq5CiWCzXV3bDpEQKBgCym\nYLQpbLOIqRfbot13v84yNDoznCI8RoQYndjtNT6h2Jwwy4RmNhJR87YsV6xO++hY\njwpas/tzMbYDC3P+Zl9nFgmVM7qBiOZDSr5CGfKMRsnYpk5py0GBkRuXx91fUlw3\n6PW7jUdEp8MoWElD/rjgdxsjCukkJNk6S+2ORyxtAoGBAJzyDHFtfERmnGjMbCNn\nHr4QIhML3MtYyItaiSVuOoq90AYOO/roK27peXh51sMiwTZApMYfKNd1p3uGuv7S\n8WouQEow3PFWl7Mxmi160U1fk+hyeam6oWCkoM9dKjCLoTs7lqESgn297fqdPae7\nvNxv2Zr/AHEgVj7ctcYgJTjp
   ```

6. **Click**: "Create & deploy"
7. **Wait**: 5-10 minutes for deployment
8. **Copy URL**: You'll get something like `https://abc123xyz.us-east-1.awsapprunner.com`

### 3️⃣ Fix Database Access (2 minutes)

Your RDS needs to allow App Runner connections:

1. Go to: https://console.aws.amazon.com/rds/
2. Select: `database-2`
3. Click: **VPC security groups**
4. Click: **Edit inbound rules**
5. **Add rule**:
   - Type: PostgreSQL
   - Port: 5432
   - Source: `0.0.0.0/0`
6. **Save rules**

### 4️⃣ Test Deployment (1 minute)

```bash
# Replace with your actual URL
export URL="https://YOUR-APP-RUNNER-URL.awsapprunner.com"

# Test health
curl $URL/health

# Should return: {"status":"healthy",...}

# Test API
curl $URL/api/plans

# Should return: {"plans":[...]}
```

### 5️⃣ Update Mobile App (2 minutes)

Update `/Users/vikasyadav/Desktop/personal/manimmobilebare/.env`:

```env
EXPO_PUBLIC_BACKEND_URL=https://YOUR-APP-RUNNER-URL.awsapprunner.com/api
```

### 6️⃣ Configure Google Play Webhook (3 minutes)

1. Go to: https://play.google.com/console
2. Select your app
3. **Monetize** → **Monetization setup**
4. Scroll to: **Real-time developer notifications**
5. Enter URL:
   ```
   https://YOUR-APP-RUNNER-URL.awsapprunner.com/api/plans/google-play/webhook
   ```
6. Click: **Send test notification**
7. **Save**

### 7️⃣ Verify Everything Works (5 minutes)

- [ ] Backend is running (check health endpoint)
- [ ] Mobile app can connect to backend
- [ ] Can purchase subscription
- [ ] Purchase is verified
- [ ] Cancel button appears
- [ ] Webhook receives test notification

---

## Summary

**Total Time**: ~30 minutes

**What You'll Have**:
- ✅ Backend running on AWS App Runner
- ✅ Automatic HTTPS certificate
- ✅ Public webhook URL
- ✅ IAP verification working
- ✅ Automatic deployments from GitHub
- ✅ ~$10-15/month cost

**Files Created**:
- ✅ `Dockerfile` - Container configuration
- ✅ `.dockerignore` - Exclude unnecessary files
- ✅ `DEPLOY_APP_RUNNER.md` - Detailed guide
- ✅ Updated `src/server.js` - Bind to 0.0.0.0

**Next Push to GitHub = Automatic Deployment!**

---

## Quick Links

- AWS App Runner: https://console.aws.amazon.com/apprunner/
- RDS Console: https://console.aws.amazon.com/rds/
- Google Play Console: https://play.google.com/console
- Detailed Guide: [DEPLOY_APP_RUNNER.md](./DEPLOY_APP_RUNNER.md)

---

## Need Help?

If deployment fails:
1. Check App Runner logs in AWS console
2. Verify all environment variables are set
3. Check RDS security group allows connections
4. Review [DEPLOY_APP_RUNNER.md](./DEPLOY_APP_RUNNER.md) troubleshooting section
