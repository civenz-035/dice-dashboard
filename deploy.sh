#!/bin/bash

# Deploy script for dice-dashboard to AWS Lightsail
# Version 2.0 - Enhanced with safety features and user confirmation

# Variables
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LIGHTSAIL_HOST="32.236.222.3"
LIGHTSAIL_USER="ubuntu"
LIGHTSAIL_KEY="~/.ssh/dice-lab-key.pem"
PHONE_HOST="100.110.26.16"
PHONE_USER="u0_a331"
PHONE_KEY="~/.ssh/dice-termux"
PHONE_PORT="8022"

# Function to check if required tools are available
check_requirements() {
    echo "Checking requirements..."
    if ! command -v npm &> /dev/null; then
        echo "❌ npm not found. Please install Node.js first."
        exit 1
    fi
    if ! command -v ssh &> /dev/null; then
        echo "❌ ssh not found. Please install SSH client."
        exit 1
    fi
    if ! command -v scp &> /dev/null; then
        echo "❌ scp not found. Please install SCP."
        exit 1
    fi
    if ! command -v git &> /dev/null; then
        echo "❌ git not found. Please install Git."
        exit 1
    fi
    echo "✅ All requirements met"
}

# Function to confirm deployment
confirm_deployment() {
    echo "⚠️  IMPORTANT: This will deploy to PRODUCTION"
    echo "Website: https://32-236-222-3.sslip.io"
    echo "API: https://32-236-222-3.sslip.io/api/health"
    echo ""
    read -p "Are you sure you want to deploy? (y/N): " -r
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "❌ Deployment cancelled"
        exit 0
    fi
}

# Function to check SSH connectivity
check_ssh_connectivity() {
    echo "Checking SSH connectivity to Lightsail..."
    if ! ssh -i $LIGHTSAIL_KEY -o ConnectTimeout=10 $LIGHTSAIL_USER@$LIGHTSAIL_HOST "echo 'Lightsail connection successful'" &> /dev/null; then
        echo "❌ Failed to connect to Lightsail"
        echo "Please check your SSH key and network connection"
        exit 1
    fi
    
    echo "Checking SSH connectivity to Termux phone..."
    if ! ssh -i $PHONE_KEY -p $PHONE_PORT -o ConnectTimeout=10 $PHONE_USER@$PHONE_HOST "echo 'Termux connection successful'" &> /dev/null; then
        echo "⚠️  Failed to connect to Termux phone (optional)"
        echo "You may need to enable Tailscale andTermux service"
    fi
}

# Function to get current version
get_current_version() {
    current_version="v$(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
    echo "Current version: $current_version"
    return 0
}

# Function to get deployment status
get_deployment_status() {
    echo "Getting deployment status..."
    if curl -s -f https://32-236-222-3.sslip.io/api/health 2>/dev/null | grep -q "ok"; then
        echo "✅ API is healthy"
    else
        echo "❌ API is not responding"
    fi
    
    if curl -s -f https://32-236-222-3.sslip.io/ 2>/dev/null | grep -q "Dice Lab"; then
        echo "✅ Website is accessible"
    else
        echo "❌ Website is not accessible"
    fi
}

# Main deployment function
deploy_frontend() {
    echo "=============================="
    echo "    BUILDING FRONTEND"
    echo "=============================="
    
    # Build the frontend
    (
        cd "$SCRIPT_DIR/frontend" || exit 1
        pwd
        echo "Installing dependencies..."
        npm install --silent || exit 1
        echo "Building frontend..."
        npm run build --silent || exit 1
    ) || { echo "❌ Frontend build failed"; exit 1; }
    
    echo "✅ Frontend built successfully"
}

# Function to commit & push changes after successful build
git_sync() {
    echo "=============================="
    echo "    GIT WORKFLOW (ADD/COMMIT/PUSH)"
    echo "=============================="

    if [[ -z "$(git -C "$REPO_ROOT" status --porcelain)" ]]; then
        echo "✓ Git working tree is clean (nothing to commit)"
        return 0
    fi

    git -C "$REPO_ROOT" status --short
    local default_msg="deploy(dice-dashboard): $(date +%Y-%m-%d_%H:%M)"
    read -p "Commit message [$default_msg]: " -r commit_msg
    commit_msg="${commit_msg:-$default_msg}"

    git -C "$REPO_ROOT" add -A && \
    git -C "$REPO_ROOT" commit -m "$commit_msg" && \
    git -C "$REPO_ROOT" push || { echo "❌ Git sync failed"; exit 1; }

    get_current_version
    echo "✅ Git synced ($current_version)"
}

# Function to deploy to Lightsail
deploy_to_lightsail() {
    echo "=============================="
    echo "    DEPLOYING TO LIGHTSAIL"
    echo "=============================="
    
    # Create backup of current site
    echo "Creating backup..."
    ssh -i $LIGHTSAIL_KEY $LIGHTSAIL_USER@$LIGHTSAIL_HOST "sudo mkdir -p /var/backups && sudo tar czf /var/backups/dice-web-$(date +%Y%m%d-%H%M%S).tgz -C /var/www dice"
    
    # Clear existing files
    echo "Clearing existing files..."
    ssh -i $LIGHTSAIL_KEY $LIGHTSAIL_USER@$LIGHTSAIL_HOST "sudo rm -rf /var/www/dice/assets /var/www/dice/index.html"
    
    # Deploy new files
    echo "Deploying new files..."
    scp -r -i $LIGHTSAIL_KEY "$SCRIPT_DIR/frontend/dist/." $LIGHTSAIL_USER@$LIGHTSAIL_HOST:/var/www/dice/
    
    echo "✅ Frontend deployed to Lightsail"
}

# Function to deploy to Termux phone (optional)
deploy_to_termux() {
    echo "=============================="
    echo "    DEPLOYING TO TERMUX PHONE"
    echo "=============================="
    
    read -p "Do you want to deploy backend to Termux phone? (y/N): " -r
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        echo "Deploying backend to Termux phone..."
        if [ -f "$SCRIPT_DIR/deploy/termux-sync.sh" ]; then
            bash "$SCRIPT_DIR/deploy/termux-sync.sh"
            echo "✅ Backend deployed to Termux phone"
        else
            echo "❌ $SCRIPT_DIR/deploy/termux-sync.sh not found"
        fi
    else
        echo "Skipped backend deployment to Termux phone"
    fi
}

# Function to verify deployment
verify_deployment() {
    echo "=============================="
    echo "    VERIFYING DEPLOYMENT"
    echo "=============================="
    
    # Verify deployment
    echo "Verifying website..."
    if curl -s -f https://32-236-222-3.sslip.io/ 2>/dev/null | grep -q 'assets/index-[^"]*\.js'; then
        echo "✅ Website is accessible"
    else
        echo "❌ Website is not accessible"
    fi
    
    echo "Verifying API..."
    if curl -s -f https://32-236-222-3.sslip.io/api/health 2>/dev/null | grep -q "ok"; then
        echo "✅ API is healthy"
    else
        echo "❌ API is not responding"
    fi
    
    # Get server info
    echo "Getting server info..."
    ssh -i $LIGHTSAIL_KEY $LIGHTSAIL_USER@$LIGHTSAIL_HOST "sudo df -h /var/www/dice && sudo ls -la /var/www/dice/"
}

# Function to display final summary
display_summary() {
    echo "=============================="
    echo "    DEPLOYMENT SUMMARY"
    echo "=============================="
    echo "Website URL: https://32-236-222-3.sslip.io"
    echo "API URL: https://32-236-222-3.sslip.io/api/health"
    echo "Deployment completed at: $(date)"
    echo ""
    echo "To check deployment status, run:"
    echo "curl -s https://32-236-222-3.sslip.io/api/health"
    echo "curl -s https://32-236-222-3.sslip.io/"
}

# Main execution
main() {
    echo "🚀 Starting deployment"
    check_requirements
    get_current_version
    get_deployment_status
    
    echo ""
    confirm_deployment
    
    echo ""
    check_ssh_connectivity
    
    echo ""
    deploy_frontend
    git_sync
    deploy_to_lightsail
    deploy_to_termux
    verify_deployment
    display_summary
    
    echo ""
    echo "🎉 Deployment completed successfully!"
}

# Execute main function
main "$@"