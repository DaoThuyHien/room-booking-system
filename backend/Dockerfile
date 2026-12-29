FROM maven:3.9.11-eclipse-temurin-25 AS build
WORKDIR /app
COPY pom.xml ./
RUN mvn -B -q dependency:go-offline
COPY src ./src
RUN mvn -B -q -DskipTests package

FROM eclipse-temurin:25-jre
WORKDIR /app
RUN groupadd --system studenthub && useradd --system --gid studenthub studenthub
COPY --from=build /app/target/studenthub-booking-1.0.0.jar app.jar
USER studenthub
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
