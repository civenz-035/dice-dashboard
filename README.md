# 🎲 Dice Lab Dashboard - AWS Amplify

Professional dice simulator dashboard with real-time monitoring and game controls.

## Architecture
- **Frontend**: React + TypeScript + Vite + TailwindCSS
- **Backend**: AWS Lambda (Python) + API Gateway + WebSocket
- **Database**: Amazon DynamoDB (sessions, configs, results)
- **Auth**: Amazon Cognito (optional)
- **Deployment**: AWS Amplify Gen2

## Features
1. Configurable Menu System - Select which fields to display
2. Fullscreen Live Monitor with real-time HUD
3. Game Controls: Pause/Resume/Stop/Stop on Hit
4. Multi-session Support
5. Preset Management
6. Mobile Responsive Design

## Getting Started

### Prerequisites
- Node.js 18+
- AWS CLI configured
- AWS Amplify CLI (`npm install -g @aws-amplify/cli`)

### Setup
```bash
cd frontend
npm install
npm run dev
```

### Deployment
```bash
npm run deploy
```

## Project Structure
```
dice-dashboard/
├── frontend/           # React app
├── backend/           # Lambda functions
├── infra/            # CDK/Amplify config
└── docs/             # Documentation
```