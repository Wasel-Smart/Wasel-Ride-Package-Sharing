/*
 * Wasel CI pipeline — validation only.
 * Production deployment and Supabase mutations are intentionally excluded.
 */
pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        timeout(time: 60, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    environment {
        CI = 'true'
        SKIP_SUPABASE_KEY_CHECK = '1'
        PLAYWRIGHT_USE_DEMO_DATA = 'true'
        PLAYWRIGHT_PORT = '4173'
        WASEL_NO_OPEN = 'true'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
                sh 'git status --short'
            }
        }

        stage('Toolchain') {
            steps {
                sh '''
                    node --version
                    npm --version
                    node -e "if (process.versions.node.split('.')[0] !== '22') { console.error('Wasel requires Node.js 22.x'); process.exit(1); }"
                '''
            }
        }

        stage('Install') {
            steps {
                sh 'npm ci --no-audit --no-fund'
            }
        }

        stage('Security and configuration') {
            steps {
                sh 'npm run secrets:check'
                sh 'npm run env:check'
                sh 'npm run verify:supabase-key --if-present'
            }
        }

        stage('Static analysis') {
            parallel {
                stage('TypeScript') {
                    steps { sh 'npm run type-check' }
                }
                stage('Lint') {
                    steps { sh 'npm run lint' }
                }
            }
        }

        stage('Unit tests and coverage') {
            steps {
                sh 'npm run verify:coverage'
            }
        }

        stage('Production build') {
            steps {
                sh 'npm run build'
            }
        }

        stage('Browser regression tests') {
            steps {
                sh 'npx playwright install chromium'
                sh 'npm run test:e2e'
            }
        }
    }

    post {
        always {
            archiveArtifacts artifacts: 'playwright-report/**,test-results/**,coverage/**', allowEmptyArchive: true
            junit testResults: '**/junit*.xml', allowEmptyResults: true
        }
        success {
            echo 'Wasel CI validation passed. This pipeline does not deploy to production.'
        }
        failure {
            echo 'Wasel CI validation failed. Production release must remain blocked.'
        }
        cleanup {
            deleteDir()
        }
    }
}
