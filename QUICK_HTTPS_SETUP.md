# Quick HTTPS Setup on EC2 (5 Commands)

## What You Need
- Domain name pointing to your EC2 IP
- SSH access to EC2

## Commands (Copy-Paste)

```bash
# 1. Install Nginx
sudo apt update && sudo apt install nginx certbot python3-certbot-nginx -y

# 2. Create Nginx config (replace YOUR_DOMAIN)
sudo tee /etc/nginx/sites-available/manim-backend > /dev/null <<EOF
server {
    listen 80;
    server_name YOUR_DOMAIN.com;
    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF

# 3. Enable site
sudo ln -s /etc/nginx/sites-available/manim-backend /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo systemctl restart nginx

# 4. Get free SSL certificate (replace YOUR_DOMAIN and YOUR_EMAIL)
sudo certbot --nginx -d YOUR_DOMAIN.com --non-interactive --agree-tos -m YOUR_EMAIL --redirect

# 5. Test
curl https://YOUR_DOMAIN.com/health
```

## Done! ✅

Your webhook URL is now: `https://YOUR_DOMAIN.com/api/plans/google-play/webhook`

## Update Mobile App

```env
# In manimmobilebare/.env
EXPO_PUBLIC_BACKEND_URL=https://YOUR_DOMAIN.com/api
```

## Update Google Play Console

1. Go to: https://play.google.com/console
2. Navigate to: **Monetize** → **Monetization setup**
3. Enter webhook URL: `https://YOUR_DOMAIN.com/api/plans/google-play/webhook`
4. Click **Send test notification**
5. Save

## Cost

- Domain: ~$10/year
- SSL Certificate: Free (Let's Encrypt)
- EC2: Your existing cost

**Total new cost**: ~$10/year

---

## Don't Have a Domain Yet?

### Cheapest Options:
1. **Namecheap**: https://www.namecheap.com (~$9/year)
2. **Porkbun**: https://porkbun.com (~$8/year)
3. **Freenom**: https://www.freenom.com (Free .tk, .ml domains)

### Free Alternatives (No Domain Needed):
- **Cloudflare Tunnel**: Free permanent HTTPS URL
- **ngrok**: Temporary HTTPS URL (free for 8 hours)

See [EC2_HTTPS_SETUP.md](./EC2_HTTPS_SETUP.md) for details.
