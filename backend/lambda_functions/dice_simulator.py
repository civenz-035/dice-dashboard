import json
import boto3
import os
import time
import math
from datetime import datetime
from typing import Dict, Any, Optional
import decimal

# Decimal encoder for DynamoDB
class DecimalEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, decimal.Decimal):
            return float(obj)
        return super(DecimalEncoder, self).default(obj)

# Initialize AWS clients
dynamodb = boto3.resource('dynamodb')
sessions_table = dynamodb.Table('DiceLabSessions')
results_table = dynamodb.Table('DiceLabResults')

def lambda_handler(event, context):
    """Main Lambda handler for dice simulation API"""
    
    # Parse request
    http_method = event.get('httpMethod', 'POST')
    path = event.get('path', '/')
    
    if path == '/api/simulate' and http_method == 'POST':
        return start_simulation(event)
    elif path == '/api/simulate/control' and http_method == 'POST':
        return control_simulation(event)
    elif path == '/api/simulate/status' and http_method == 'GET':
        return get_simulation_status(event)
    elif path == '/api/presets' and http_method == 'GET':
        return get_presets(event)
    elif path == '/api/config' and http_method == 'POST':
        return save_config(event)
    elif path == '/api/config' and http_method == 'GET':
        return get_config(event)
    else:
        return {
            'statusCode': 404,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({'error': 'Not found'})
        }

def start_simulation(event: Dict[str, Any]) -> Dict[str, Any]:
    """Start a new dice simulation"""
    try:
        body = json.loads(event.get('body', '{}'))
        
        # Extract parameters
        session_id = str(int(time.time() * 1000))  # Use timestamp as ID
        config = {
            'base_bet': float(body.get('base_bet', 1.0)),
            'balance': float(body.get('balance', 100.0)),
            'multiplier': float(body.get('multiplier', 2.0)),
            'chance': float(body.get('chance', 49.5)),
            'mode': int(body.get('mode', 2)),
            'rounds': int(body.get('rounds', 1000)),
            'risk_percentage': float(body.get('risk_percentage', 0.1)),
            'stop_on_profit': float(body.get('stop_on_profit', 0.0)),
            'stop_on_loss': float(body.get('stop_on_loss', 0.0)),
            'martingale': bool(body.get('martingale', False)),
            'user_id': body.get('user_id', 'anonymous')
        }
        
        # Create session record
        session = {
            'sessionId': session_id,
            'userId': config['user_id'],
            'config': config,
            'status': 'running',
            'currentRound': 0,
            'currentBalance': config['balance'],
            'currentProfit': 0.0,
            'currentBet': config['base_bet'],
            'wins': 0,
            'losses': 0,
            'startTime': int(time.time()),
            'lastUpdate': int(time.time())
        }
        
        # Save to DynamoDB
        sessions_table.put_item(Item=session)
        
        # Return simulation info
        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({
                'success': True,
                'sessionId': session_id,
                'message': 'Simulation started'
            }, cls=DecimalEncoder)
        }
        
    except Exception as e:
        return {
            'statusCode': 500,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({'error': str(e)})
        }

def control_simulation(event: Dict[str, Any]) -> Dict[str, Any]:
    """Control (pause/stop/resume) a running simulation"""
    try:
        body = json.loads(event.get('body', '{}'))
        session_id = body.get('sessionId')
        action = body.get('action')  # pause, resume, stop, stop_on_hit
        
        if not session_id or not action:
            return {
                'statusCode': 400,
                'headers': {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                },
                'body': json.dumps({'error': 'Missing sessionId or action'})
            }
        
        # Update session status
        sessions_table.update_item(
            Key={'sessionId': session_id},
            UpdateExpression='SET #status = :status, lastUpdate = :time',
            ExpressionAttributeNames={'#status': 'status'},
            ExpressionAttributeValues={
                ':status': action,
                ':time': int(time.time())
            }
        )
        
        # If stopping, save final results
        if action in ['stopped', 'stopped_on_hit']:
            save_final_results(session_id)
        
        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({
                'success': True,
                'message': f'Simulation {action}'
            })
        }
        
    except Exception as e:
        return {
            'statusCode': 500,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({'error': str(e)})
        }

def run_dice_simulation(config: Dict[str, Any]) -> Dict[str, Any]:
    """Core dice simulation logic"""
    balance = config['balance']
    base_bet = config['base_bet']
    multiplier = config['multiplier']
    chance = config['chance'] / 100
    rounds = config['rounds']
    mode = config['mode']
    
    results = {
        'finalBalance': balance,
        'finalProfit': 0.0,
        'maxBalance': balance,
        'minBalance': balance,
        'maxDrawdown': 0.0,
        'winRate': 0.0,
        'roundsCompleted': 0,
        'totalWins': 0,
        'totalLosses': 0,
        'equityCurve': []
    }
    
    current_bet = base_bet
    
    for round_num in range(1, rounds + 1):
        # Check if bet exceeds balance
        if current_bet > balance:
            break
            
        # Simulate dice roll
        is_win = (math.random() < chance)
        
        if is_win:
            win_amount = current_bet * multiplier
            balance += win_amount
            results['totalWins'] += 1
            
            # Mode-specific logic
            if mode == 1:  # Escalation mode
                current_bet = base_bet * (1 + (results['totalWins'] * 0.1))
            elif mode == 2:  # High-frequency mode
                current_bet = base_bet
            elif mode == 3:  # Dual-strategy mode
                current_bet = base_bet
            elif config.get('martingale', False):
                current_bet = base_bet  # Reset on win for Martingale
        else:
            balance -= current_bet
            results['totalLosses'] += 1
            
            # Mode-specific logic
            if mode == 1:  # Escalation mode
                current_bet = max(base_bet, current_bet * 0.9)
            elif mode == 2:  # High-frequency mode
                current_bet = base_bet
            elif mode == 3:  # Dual-strategy mode
                current_bet = min(current_bet * 1.5, balance * 0.1)
            elif config.get('martingale', False):
                current_bet = current_bet * 2  # Double on loss for Martingale
        
        # Update metrics
        results['finalBalance'] = balance
        results['maxBalance'] = max(results['maxBalance'], balance)
        results['minBalance'] = min(results['minBalance'], balance)
        drawdown = (results['maxBalance'] - balance) / results['maxBalance'] * 100
        results['maxDrawdown'] = max(results['maxDrawdown'], drawdown)
        
        # Record equity point (every 10 rounds for efficiency)
        if round_num % 10 == 0:
            results['equityCurve'].append({
                'round': round_num,
                'balance': balance,
                'bet': current_bet
            })
        
        # Check stop conditions
        if config.get('stop_on_profit', 0) > 0 and balance - config['balance'] >= config['stop_on_profit']:
            break
        if config.get('stop_on_loss', 0) > 0 and config['balance'] - balance >= config['stop_on_loss']:
            break
            
        results['roundsCompleted'] = round_num
    
    # Calculate final metrics
    total_rounds = results['totalWins'] + results['totalLosses']
    results['winRate'] = (results['totalWins'] / total_rounds * 100) if total_rounds > 0 else 0
    results['finalProfit'] = results['finalBalance'] - config['balance']
    
    return results

def get_simulation_status(event: Dict[str, Any]) -> Dict[str, Any]:
    """Get current status of a simulation"""
    try:
        session_id = event.get('queryStringParameters', {}).get('sessionId')
        
        if not session_id:
            return {
                'statusCode': 400,
                'headers': {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                },
                'body': json.dumps({'error': 'Missing sessionId'})
            }
        
        # Get session from DynamoDB
        response = sessions_table.get_item(Key={'sessionId': session_id})
        session = response.get('Item')
        
        if not session:
            return {
                'statusCode': 404,
                'headers': {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                },
                'body': json.dumps({'error': 'Session not found'})
            }
        
        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps(session, cls=DecimalEncoder)
        }
        
    except Exception as e:
        return {
            'statusCode': 500,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({'error': str(e)})
        }

def get_presets(event: Dict[str, Any]) -> Dict[str, Any]:
    """Get available simulation presets"""
    presets = {
        'conservative': {
            'name': 'Conservative',
            'description': 'Low risk, slow growth',
            'base_bet': 0.5,
            'multiplier': 1.5,
            'chance': 60.0,
            'risk_percentage': 0.05,
            'stop_on_loss': 10.0
        },
        'aggressive': {
            'name': 'Aggressive',
            'description': 'High risk, quick profit',
            'base_bet': 2.0,
            'multiplier': 3.0,
            'chance': 40.0,
            'risk_percentage': 0.2,
            'stop_on_profit': 20.0
        },
        'research': {
            'name': 'Research Mode',
            'description': 'Long simulation, data collection',
            'base_bet': 1.0,
            'multiplier': 2.0,
            'chance': 49.5,
            'rounds': 10000,
            'risk_percentage': 0.1
        },
        'live_test': {
            'name': 'Live Testing',
            'description': 'Small rounds, quick feedback',
            'base_bet': 1.0,
            'multiplier': 2.0,
            'chance': 49.5,
            'rounds': 100,
            'risk_percentage': 0.1
        }
    }
    
    return {
        'statusCode': 200,
        'headers': {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        },
        'body': json.dumps(presets, cls=DecimalEncoder)
    }

def save_config(event: Dict[str, Any]) -> Dict[str, Any]:
    """Save user configuration"""
    try:
        body = json.loads(event.get('body', '{}'))
        user_id = body.get('user_id', 'default')
        
        # In a real app, you'd save to DynamoDB
        # For now, return success
        
        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({
                'success': True,
                'message': 'Configuration saved'
            })
        }
        
    except Exception as e:
        return {
            'statusCode': 500,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({'error': str(e)})
        }

def get_config(event: Dict[str, Any]) -> Dict[str, Any]:
    """Get user configuration"""
    user_id = event.get('queryStringParameters', {}).get('user_id', 'default')
    
    # Return default config
    config = {
        'base_bet': 1.0,
        'balance': 100.0,
        'multiplier': 2.0,
        'chance': 49.5,
        'mode': 2,
        'rounds': 1000,
        'risk_percentage': 0.1
    }
    
    return {
        'statusCode': 200,
        'headers': {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        },
        'body': json.dumps(config, cls=DecimalEncoder)
    }

def save_final_results(session_id: str):
    """Save final simulation results to results table"""
    try:
        # Get session data
        response = sessions_table.get_item(Key={'sessionId': session_id})
        session = response.get('Item')
        
        if session:
            # Move to results table
            results_table.put_item(Item=session)
            
            # Optionally delete from sessions table
            # sessions_table.delete_item(Key={'sessionId': session_id})
            
    except Exception as e:
        print(f"Error saving final results: {e}")

if __name__ == '__main__':
    # Local testing
    test_event = {
        'httpMethod': 'POST',
        'path': '/api/simulate',
        'body': json.dumps({
            'base_bet': 1.0,
            'balance': 100.0,
            'multiplier': 2.0,
            'chance': 49.5,
            'mode': 2,
            'rounds': 100,
            'user_id': 'test_user'
        })
    }
    
    result = lambda_handler(test_event, None)
    print(json.dumps(result, indent=2))