# Deploy to AWS App Runner - Step by Step

## Prerequisites
- ✅ AWS Account
- ✅ GitHub account
- ✅ Your backend code ready (you have this!)

## Step 1: Push Code to GitHub

```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Initialize git if not already done
git init

# Create .gitignore to exclude sensitive files
cat > .gitignore << 'EOF'
node_modules/
.env
npm-debug.log
.DS_Store
EOF

# Add files
git add .
git commit -m "Prepare backend for App Runner deployment"

# Create a new repository on GitHub (go to github.com/new)
# Name it: manim-backend

# Link to GitHub (replace YOUR_USERNAME)
git remote add origin https://github.com/YOUR_USERNAME/manim-backend.git
git branch -M main
git push -u origin main
```

## Step 2: Deploy to AWS App Runner

### Option A: Using AWS Console (Easier)

1. **Go to AWS App Runner Console**
   - Navigate to: https://console.aws.amazon.com/apprunner/
   - Select your region (e.g., us-east-1)

2. **Create Service**
   - Click "Create service"
   - Source: **Source code repository**
   - Connect to GitHub:
     - Click "Add new"
     - Authenticate with GitHub
     - Grant App Runner access

3. **Configure Repository**
   - Select your repository: `manim-backend`
   - Branch: `main`
   - Deployment trigger: **Automatic** (deploys on every push)

4. **Configure Build**
   - Build command: (leave empty, Docker handles this)
   - Start command: (leave empty, Dockerfile CMD handles this)
   - Port: `3000`

5. **Configure Service**
   - Service name: `manim-backend`
   - CPU: 1 vCPU
   - Memory: 2 GB
   - Auto scaling: 1-3 instances

6. **Configure Environment Variables**
   Click "Add environment variable" for each:

   ```
   PORT=3000
   NODE_ENV=production

   # Database
   DB_HOST=database-2.c25ge2w2ecs3.us-east-1.rds.amazonaws.com
   DB_PORT=5432
   DB_NAME=postgres
   DB_USER=postgres
   DB_PASSWORD=1xnoWV4BaavZ5p4A3Nf1

   # JWT
   JWT_SECRET=4Hk1TF5yc1o1DMWv1E8q2xgVHW1KXrmjRT6dCE0KUd0=

   # Google OAuth
   GOOGLE_CLIENT_ID=132129318418-97cf6otdii3p3tvpvddo03slhb9h0aj4.apps.googleusercontent.com

   # Lambda API
   LAMBDA_API_URL=https://k9hc2eqkx9.execute-api.us-east-1.amazonaws.com/prod/generate

   # Google Play IAP
   ANDROID_PACKAGE_NAME=com.manim.mobile
   GP_SUB_PRO_ID=6qlzwmzm
   EXPO_PUBLIC_ANDROID_SUB_PRO_ID=6qlzwmzm
   GOOGLE_SERVICE_ACCOUNT_EMAIL=play-billing-verification@manimai-e54d2.iam.gserviceaccount.com
   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY=nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC766Vy+asTOI3v\nYBTqMWvM4FxvIUb/hasCXWen+fEu2yYFt9TJhs3bZHt3h6uf6wHG7OeTwy9J8IPe\nrZ/6tWpkK62uSaknjG/VsAO38BnisLVht7nUqivipFl0g8Pl8Q9VIsMxNSnFJE/n\n0UPb5HwH6CD+x7STLaFgnCOykZO+NgK9cbNmemanN+hqAW8eIeKy8eGiSonFaZtN\nBd5Kr1PdfKPR8ludybYAzEfx8Hg1AkYj1smRifeeSTfjuN+MK6Tuyt9mesTcLGBF\nG5akKDFnbEAkABOlSVKB1uoY8uCuNFbtgMZ/XtWp5497SR6k6RYplcpJD0jqaDG0\nC6h9YeOrAgMBAAECggEACpKHFBeUad6FK1Uwmz2dKIFSgftEmmY24q+szMHRl8bD\nKVz+m9K5n/qG8O8d/aXD/rqTJSuJuUAbhmDzS31Ll1SKKKOPrW0Hv7IJS4U2sTVe\nE9M5biVsYz7G1gWYKGAhcjM9+XWmiQ2L10/dLWP56TUq+6dY2YaE+g5ex18yvJrT\nJ9SWAUDkQYGJ+8hs945u7Puzq4pmwWnlYBQc04ejW+Z/rnl7t97qCWTy9v+GyW1o\n6JOust+lqXfe75OA4wpu4MTTsJ6psZVR2fklkpIQa2tcYCdNaPRTlL1IkpDXOX6k\nDmGd+20v8xmtLz7IH94VypoJk/W0W89stKEdxt7s8QKBgQDrZASeKjf5XofpzNB2\nZs9hfGPJ0UTWscVpVNe9zpKYfUxsvEuwqISPLGh8Mhy7tE2r8gs7D6Gf+gafRorJ\nyZfGydUg2FgKdfFuuioFCQquRHnvt6RFG493GvL1RahOzEWwjlK6onSowoRn5Dxw\neKlhp8DfHuMBsTN6gzdQ9ZqWEQKBgQDMX6TuVlaN6rLgcAvkTDCYg1nevbVeKUeP\njr/pT9FLr5mM87q4VW/mZZeoLSk98lgG8hQmFDW/sLT2iY5XEiwWaU0AYTeHXwBj\nxYQWHUEzWqxlsGcc3AU1VOc9V8dzGCH2h1V1Q3W74KhZ1DiHPwsQr1zcB2crJPmN\nVzzAkR+x+wKBgQCHVvV0vw952IlKuxEs0oXwJiX11tW+n23C1x5IKqqM9JXpewYF\n5454B2934RQ2ND/oWf1tEtq58Xa3Q0bvKHKUwF1DSkCsmw2avX0FciJq+kIluy++\n8E63i44fydIwpDB5iAs29csfcN/SIB9EB4xT8rDpWIfq5CiWCzXV3bDpEQKBgCym\nYLQpbLOIqRfbot13v84yNDoznCI8RoQYndjtNT6h2Jwwy4RmNhJR87YsV6xO++hY\njwpas/tzMbYDC3P+Zl9nFgmVM7qBiOZDSr5CGfKMRsnYpk5py0GBkRuXx91fUlw3\n6PW7jUdEp8MoWElD/rjgdxsjCukkJNk6S+2ORyxtAoGBAJzyDHFtfERmnGjMbCNn\nHr4QIhML3MtYyItaiSVuOoq90AYOO/roK27peXh51sMiwTZApMYfKNd1p3uGuv7S\n8WouQEow3PFWl7Mxmi160U1fk+hyeam6oWCkoM9dKjCLoTs7lqESgn297fqdPae7\nvNxv2Zr/AHEgVj7ctcYgJTjp
   ```

7. **Review and Create**
   - Review all settings
   - Click "Create & deploy"

8. **Wait for Deployment** (5-10 minutes)
   - App Runner will:
     - Build your Docker image
     - Deploy the service
     - Provision HTTPS certificate
     - Provide a public URL

9. **Get Your URL**
   - Once deployed, you'll see a URL like:
   - `https://abc123xyz.us-east-1.awsapprunner.com`
   - **This is your webhook URL!**

### Option B: Using AWS CLI (Advanced)

```bash
# Install AWS CLI if needed
# brew install awscli  # macOS
# or visit: https://aws.amazon.com/cli/

# Configure AWS CLI
aws configure

# Create apprunner.yaml for configuration
cat > apprunner.yaml << 'EOF'
version: 1.0
runtime: nodejs18
build:
  commands:
    build:
      - npm ci --only=production
run:
  runtime-version: 18
  command: npm start
  network:
    port: 3000
    env: PORT
  env:
    - name: NODE_ENV
      value: production
EOF

# Deploy will be done via console for easier env var setup
```

## Step 3: Configure Database Security Group

Your RDS database needs to allow connections from App Runner:

1. Go to **RDS Console** → **Databases** → `database-2`
2. Click on **VPC security groups**
3. Click **Edit inbound rules**
4. Add rule:
   - Type: PostgreSQL
   - Port: 5432
   - Source: Custom → `0.0.0.0/0` (or restrict to App Runner IP range)
5. Save

**Better option**: Use VPC Connector in App Runner settings to put App Runner in your VPC.

## Step 4: Test Your Deployment

```bash
# Replace with your actual App Runner URL
export APP_RUNNER_URL="https://abc123xyz.us-east-1.awsapprunner.com"

# Test health check
curl $APP_RUNNER_URL/health

# Expected response:
# {"status":"healthy","timestamp":"2025-12-07T...","uptime":123.45}

# Test API endpoint
curl $APP_RUNNER_URL/api/plans

# Test webhook endpoint (should return 400 without payload)
curl -X POST $APP_RUNNER_URL/api/plans/google-play/webhook
```

## Step 5: Update Mobile App

Update your mobile app's `.env` file:

```env
# Replace with your actual App Runner URL
EXPO_PUBLIC_BACKEND_URL=https://abc123xyz.us-east-1.awsapprunner.com/api
```

Rebuild and test your app!

## Step 6: Configure Google Play Webhook

1. Go to **Google Play Console**
2. Navigate to **Monetize** → **Monetization setup**
3. Scroll to **Real-time developer notifications**
4. Enter webhook URL:
   ```
   https://abc123xyz.us-east-1.awsapprunner.com/api/plans/google-play/webhook
   ```
5. Click **Send test notification** to verify
6. Save

## Step 7: Monitor Your Deployment

### View Logs in AWS Console
1. Go to App Runner service
2. Click **Logs** tab
3. View real-time logs

### View Metrics
1. Click **Metrics** tab
2. Monitor:
   - Request count
   - Response time
   - CPU/Memory usage
   - Active instances

## Troubleshooting

### Deployment Failed
- Check logs in App Runner console
- Verify Dockerfile syntax
- Ensure all dependencies in package.json

### Can't Connect to Database
- Check RDS security group allows App Runner
- Verify database credentials in environment variables
- Consider using VPC Connector

### Environment Variables Not Working
- Ensure they're properly formatted (no quotes needed)
- For multiline values (like private key), use `\n` for newlines
- Restart service after changing env vars

### Webhook Not Receiving Notifications
- Verify URL is accessible: `curl https://your-url.com/health`
- Check logs for incoming webhook requests
- Ensure endpoint returns 200 status code

## Cost Estimate

AWS App Runner pricing:
- **Compute**: $0.007/vCPU-hour + $0.0008/GB-hour
- **Requests**: $0.40 per million requests

**Example Monthly Cost**:
- 1 vCPU, 2 GB, 24/7: ~$10/month
- 100K requests/month: ~$0.04
- **Total**: ~$10-15/month

Much cheaper than managing EC2 + ALB + Certificate Manager!

## Automatic Deployments

Every time you push to `main` branch:
1. App Runner automatically detects the change
2. Builds new Docker image
3. Deploys with zero downtime
4. Keeps previous version running during deployment

```bash
# Make a change
echo "console.log('Updated!');" >> src/server.js

# Push to GitHub
git add .
git commit -m "Update server"
git push

# App Runner will automatically deploy in ~5 minutes!
```

## Next Steps

- ✅ Deploy backend to App Runner
- ✅ Get HTTPS URL automatically
- ✅ Configure webhook in Google Play Console
- ✅ Update mobile app with new backend URL
- ✅ Test IAP flow end-to-end
- ✅ Monitor logs and metrics

## Summary

**What You Get**:
- ✅ Automatic HTTPS certificate
- ✅ Public URL for webhooks
- ✅ Auto-scaling (1-3 instances)
- ✅ Zero-downtime deployments
- ✅ Automatic deployments from GitHub
- ✅ Built-in monitoring and logs
- ✅ ~$10-15/month cost

**No More Worrying About**:
- ❌ SSL certificate management
- ❌ Domain configuration
- ❌ Server updates
- ❌ Load balancing
- ❌ Auto-scaling setup

Perfect for your backend! 🚀
