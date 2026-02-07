.PHONY: test test-unit test-integration test-frontend test-all test-dashboard

test-unit:
	cd backend && python -m pytest app/ -v --tb=short -m "not integration and not netbox"

test-integration:
	cd backend && python -m pytest tests_integration/ -v --tb=short -m integration

test-frontend:
	cd frontend && npx vitest run --reporter=verbose

test-all: test-unit test-frontend test-integration

test: test-unit

test-dashboard:
	cd backend && python test_dashboard.py
