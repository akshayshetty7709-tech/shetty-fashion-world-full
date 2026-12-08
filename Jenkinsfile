pipeline {
    agent any

    environment {
        SONAR_PROJECT_KEY  = 'shetty-fashion-world'
        SONAR_PROJECT_NAME = 'shetty-fashion-world'
        HARBOR             = '15.206.68.130 /shetty-fashion-world'   // Harbor project must exist
        TAG                = "${env.BUILD_NUMBER}"                  // unique tag per build; 'latest' is also pushed
        DEPLOY_HOST        = 'ubuntu@15.206.68.130'
        DEPLOY_DIR         = '/home/ubuntu/Backend'
        SERVICES           = 'frontend api-gateway user-service product-service cart-service order-service payment-service'
    }

    stages {
        stage('Checkout for Sonar Scan') {
            steps {
                sshagent(['backend-sample-key']) {
                    sh '''
                      rm -rf sonar-src
                      GIT_SSH_COMMAND="ssh -o StrictHostKeyChecking=no" \
                      git clone -b adding/Harbor https://github.com/akshayshetty7709-tech/Backend-sample.git sonar-src
                    '''
                }
            }
        }

        stage('SonarQube Analysis') {
            steps {
                dir('sonar-src') {
                    script {
                        def scannerHome = tool 'SonarScanner'
                        withSonarQubeEnv('SonarQube') {
                            sh """
                              ${scannerHome}/bin/sonar-scanner \
                                -Dsonar.projectKey=${SONAR_PROJECT_KEY} \
                                -Dsonar.projectName='${SONAR_PROJECT_NAME}' \
                                -Dsonar.sources=. \
                                -Dsonar.exclusions=**/node_modules/**,**/dist/**,**/build/**,**/*.spec.*,**/*.test.*
                            """
                        }
                    }
                }
            }
        }

        stage('Quality Gate') {
            steps {
                // Needs a SonarQube webhook: <JENKINS_URL>/sonarqube-webhook/
                timeout(time: 5, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }

        stage('Copy Source to Deploy Server') {
            steps {
                sshagent(['backend-sample-key']) {
                    sh '''
                      ssh -o StrictHostKeyChecking=no $DEPLOY_HOST "mkdir -p $DEPLOY_DIR"
                      tar -C sonar-src --exclude=.git --exclude=node_modules -cf - . \
                        | ssh -o StrictHostKeyChecking=no $DEPLOY_HOST "tar -C $DEPLOY_DIR -xf -"
                    '''
                }
            }
        }

        stage('Add Environment File') {
            steps {
                sshagent(['backend-sample-key']) {
                    withCredentials([
                        file(credentialsId: 'backend-sample', variable: 'ENV_FILE')
                    ]) {
                        sh '''
                            scp -o StrictHostKeyChecking=no "$ENV_FILE" $DEPLOY_HOST:$DEPLOY_DIR/.env
                            ssh -o StrictHostKeyChecking=no $DEPLOY_HOST "chmod 600 $DEPLOY_DIR/.env"
                        '''
                    }
                }
            }
        }

        stage('Build Images') {
            steps {
                sshagent(['backend-sample-key']) {
                    // $HARBOR / $TAG / $DEPLOY_* expand here, then are exported on the server
                    sh '''
                      ssh -o StrictHostKeyChecking=no $DEPLOY_HOST "
                        set -e
                        cd $DEPLOY_DIR
                        export HARBOR=$HARBOR TAG=$TAG
                        docker compose build
                      "
                    '''
                }
            }
        }

        stage('Push Images to Harbor') {
            steps {
                withCredentials([usernamePassword(
                    credentialsId: 'harbor-creds',
                    usernameVariable: 'H_USER',
                    passwordVariable: 'H_PASS'
                )]) {
                    sshagent(['backend-sample-key']) {
                        sh '''
                          echo "$H_PASS" | ssh -o StrictHostKeyChecking=no $DEPLOY_HOST \
                            "docker login 15.206.68.130 -u $H_USER --password-stdin"

                          ssh -o StrictHostKeyChecking=no $DEPLOY_HOST "
                            set -e
                            for svc in $SERVICES; do
                              docker push $HARBOR/\\$svc:$TAG
                              docker tag  $HARBOR/\\$svc:$TAG $HARBOR/\\$svc:latest
                              docker push $HARBOR/\\$svc:latest
                            done
                          "
                        '''
                    }
                }
            }
        }

        stage('Deploy with Docker Compose') {
            steps {
                sshagent(['backend-sample-key']) {
                    sh '''
                      ssh -o StrictHostKeyChecking=no $DEPLOY_HOST "
                        set -e
                        cd $DEPLOY_DIR
                        export HARBOR=$HARBOR TAG=$TAG
                        docker compose down || true
                        docker compose up -d
                        docker image prune -f
                      "
                    '''
                }
            }
        }

        stage('Smoke Test') {
            steps {
                sshagent(['backend-sample-key']) {
                    // waits up to ~1 minute for every backend service to be healthy AND the website (port 80)
                    // to reach the gateway through /api
                    sh '''
                      ssh -o StrictHostKeyChecking=no $DEPLOY_HOST 'for i in $(seq 1 12); do curl -fsS http://localhost:3000/health/all && curl -fsS http://localhost/api/health && exit 0; sleep 5; done; exit 1'
                    '''
                }
            }
        }
    }

    post {
        always {
            sh 'rm -rf sonar-src || true'
        }
    }
}
