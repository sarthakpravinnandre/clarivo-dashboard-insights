"""
Test the main FastAPI application
"""
import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_root():
    """Test the root endpoint"""
    response = client.get("/")
    assert response.status_code == 200
    assert response.json() == {"message": "Clarivo API is running"}

def test_health_check():
    """Test the health check endpoint"""
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert data["service"] == "clarivo-api"

def test_api_v1():
    """Test the API v1 endpoint"""
    response = client.get("/api/v1/")
    assert response.status_code == 200
    assert response.json() == {"message": "Clarivo API v1 - Enhanced with SQLite and AI Analytics"}