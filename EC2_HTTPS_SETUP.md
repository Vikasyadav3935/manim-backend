# Setup HTTPS/SSL on EC2 for Free

This guide will help you set up **free HTTPS** on your EC2 instance using **Let's Encrypt** and **Nginx**.

## Prerequisites

- ✅ EC2 instance running (you have this)
- ✅ Node.js backend running on port 3000 (you have this)
- ✅ A domain name (or use a free subdomain service)

---

## Option 1: With Your Own Domain (Best)

### Step 1: Get a Domain (if you don't have one)

**Free Options**:
- **Freenom**: https://www.freenom.com (Free .tk, .ml, .ga, etc.)
- **DuckDNS**: https://www.duckdns.org (Free subdomain)
- **No-IP**: https://www.noip.com (Free subdomain)

**Paid Options** (Recommended):
- **Namecheap**: ~$10/year
- **GoDaddy**: ~$12/year
- **Google Domains**: ~$12/year

### Step 2: Point Domain to EC2

1. **Get your EC2 Public IP**:
   ```bash
   # In EC2 console, copy your instance's Public IPv4 address
   # Example: 18.136.207.249
   ```

2. **Add DNS A Record**:
   - Go to your domain registrar's DNS settings
   - Add an **A Record**:
     - **Name/Host**: `@` (for root domain) or `api` (for subdomain)
     - **Type**: A
     - **Value**: Your EC2 IP (e.g., `18.136.207.249`)
     - **TTL**: 300 (5 minutes)

   Examples:
   - `yourdomain.com` → `18.136.207.249`
   - `api.yourdomain.com` → `18.136.207.249`

3. **Wait for DNS propagation** (1-30 minutes):
   ```bash
   # Check if DNS is working
   nslookup yourdomain.com
   # Should show your EC2 IP
   ```

### Step 3: SSH into Your EC2

```bash
# Replace with your EC2 key and IP
ssh -i your-key.pem ubuntu@18.136.207.249
```

### Step 4: Install Nginx

```bash
# Update packages
sudo apt update

# Install Nginx
sudo apt install nginx -y

# Check Nginx is running
sudo systemctl status nginx
```

### Step 5: Configure Nginx as Reverse Proxy

Create Nginx configuration:

```bash
# Create config file
sudo nano /etc/nginx/sites-available/manim-backend
```

Paste this configuration (replace `yourdomain.com` with your actual domain):

```nginx
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

**Save and exit**: `Ctrl+X`, then `Y`, then `Enter`

Enable the site:

```bash
# Create symbolic link
sudo ln -s /etc/nginx/sites-available/manim-backend /etc/nginx/sites-enabled/

# Remove default site (optional)
sudo rm /etc/nginx/sites-enabled/default

# Test configuration
sudo nginx -t

# Should show: syntax is ok

# Restart Nginx
sudo systemctl restart nginx
```

### Step 6: Install Certbot (Let's Encrypt)

```bash
# Install Certbot
sudo apt install certbot python3-certbot-nginx -y
```

### Step 7: Get Free SSL Certificate

```bash
# Get certificate (replace with your domain)
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com

# Follow the prompts:
# 1. Enter your email
# 2. Agree to terms (Y)
# 3. Share email? (N)
# 4. Redirect HTTP to HTTPS? (2 - Yes)
```

**That's it!** Your site is now HTTPS! 🎉

### Step 8: Test Your Setup

```bash
# Test HTTPS
curl https://yourdomain.com/health

# Should return: {"status":"healthy",...}
```

### Step 9: Auto-Renewal (Important!)

Certificates expire every 90 days. Set up auto-renewal:

```bash
# Test renewal
sudo certbot renew --dry-run

# Should show: Congratulations, all simulated renewals succeeded

# Auto-renewal is already set up via cron!
# Certificate will auto-renew 30 days before expiry
```

### Step 10: Update Security Group

Allow HTTPS traffic:

1. Go to **EC2 Console** → **Security Groups**
2. Select your instance's security group
3. **Edit inbound rules**
4. **Add rule**:
   - Type: HTTPS
   - Port: 443
   - Source: 0.0.0.0/0
5. **Save**

### Step 11: Update Mobile App

Update your app's `.env`:

```env
EXPO_PUBLIC_BACKEND_URL=https://yourdomain.com/api
```

---

## Option 2: Without Domain (Using ngrok - Temporary)

If you don't want to buy a domain right now:

### Install ngrok on EC2

```bash
# On your EC2 instance
wget https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz
tar xvzf ngrok-v3-stable-linux-amd64.tgz
sudo mv ngrok /usr/local/bin/ngrok

# Sign up at ngrok.com and get auth token
ngrok config add-authtoken YOUR_AUTH_TOKEN

# Start ngrok
ngrok http 3000
```

You'll get a URL like: `https://abc123.ngrok-free.app`

**Pros**:
- ✅ Instant HTTPS
- ✅ No domain needed
- ✅ Free tier available

**Cons**:
- ⚠️ Free URLs change every 8 hours
- ⚠️ Paid tier ($8/month) for permanent URL
- ⚠️ Not ideal for production

---

## Option 3: Without Domain (Using Cloudflare Tunnel - Free & Permanent)

Best free option without buying a domain!

### Install Cloudflare Tunnel on EC2

```bash
# Download cloudflared
wget https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i cloudflared-linux-amd64.deb

# Login to Cloudflare
cloudflared tunnel login
# This will open a browser - authenticate

# Create tunnel
cloudflared tunnel create manim-backend

# Note the tunnel ID shown

# Create config
mkdir -p ~/.cloudflared
nano ~/.cloudflared/config.yml
```

Paste this:

```yaml
tunnel: YOUR_TUNNEL_ID
credentials-file: /home/ubuntu/.cloudflared/YOUR_TUNNEL_ID.json

ingress:
  - hostname: YOUR_TUNNEL_NAME.cfargotunnel.com
    service: http://localhost:3000
  - service: http_status:404
```

Start tunnel:

```bash
# Run tunnel
cloudflared tunnel run manim-backend

# You'll get a URL like:
# https://manim-backend-abc123.trycloudflare.com
```

**To run as service** (keeps running):

```bash
sudo cloudflared service install
sudo systemctl enable cloudflared
sudo systemctl start cloudflared
```

**Pros**:
- ✅ Free forever
- ✅ Permanent URL
- ✅ HTTPS included
- ✅ No domain needed
- ✅ DDoS protection

---

## Recommended Approach for You

### For Testing (Next Hour)
**Use ngrok** - Quick and easy

### For Production (Long-term)
**Option 1: Domain + Let's Encrypt** - Most professional

**Why**:
- Free SSL certificate (Let's Encrypt)
- Auto-renewal
- Full control
- Professional appearance
- Costs: ~$10-12/year for domain

---

## Complete Setup Commands (Domain + Let's Encrypt)

Here's the complete script to copy-paste:

```bash
# === SSH into EC2 ===
ssh -i your-key.pem ubuntu@YOUR_EC2_IP

# === Install Nginx ===
sudo apt update
sudo apt install nginx -y

# === Create Nginx Config ===
sudo tee /etc/nginx/sites-available/manim-backend > /dev/null <<EOF
server {
    listen 80;
    server_name YOUR_DOMAIN.com www.YOUR_DOMAIN.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
    }
}
EOF

# === Enable Site ===
sudo ln -s /etc/nginx/sites-available/manim-backend /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl restart nginx

# === Install Certbot ===
sudo apt install certbot python3-certbot-nginx -y

# === Get SSL Certificate ===
sudo certbot --nginx -d YOUR_DOMAIN.com -d www.YOUR_DOMAIN.com

# === Test Auto-Renewal ===
sudo certbot renew --dry-run

# === Done! ===
echo "HTTPS is now active at https://YOUR_DOMAIN.com"
```

Just replace `YOUR_DOMAIN.com` and `YOUR_EC2_IP`!

---

## Troubleshooting

### "Connection refused"
- Check backend is running: `pm2 status` or `systemctl status manim-backend`
- Check Nginx is running: `sudo systemctl status nginx`

### "Certificate not found"
- DNS not propagated yet - wait 30 minutes
- Check DNS: `nslookup yourdomain.com`

### "502 Bad Gateway"
- Backend not running on port 3000
- Check: `curl http://localhost:3000/health`

### Nginx won't start
- Check config: `sudo nginx -t`
- View errors: `sudo journalctl -u nginx -n 50`

---

## Cost Comparison

| Option | Cost | Setup Time | Permanent? |
|--------|------|------------|------------|
| **Let's Encrypt + Domain** | $10-12/year | 20 min | ✅ Yes |
| **ngrok Free** | $0 | 2 min | ❌ No (8 hours) |
| **ngrok Paid** | $8/month | 2 min | ✅ Yes |
| **Cloudflare Tunnel** | $0 | 10 min | ✅ Yes |
| **App Runner** | $10-15/month | 30 min | ✅ Yes |

**My recommendation**: Get a cheap domain ($10/year) + Let's Encrypt (free)

**Total annual cost**: $10-12/year for professional setup!

---

## Next Steps

1. **Choose your approach** (I recommend Domain + Let's Encrypt)
2. **Follow the setup commands** above
3. **Test your HTTPS URL**
4. **Update mobile app** with HTTPS URL
5. **Configure Google Play webhook** with HTTPS URL

Need help with any step? Let me know!
