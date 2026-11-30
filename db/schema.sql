-- Run4fun database schema (MariaDB 11.8, database `run4fun` on db.andrix.se).
-- Mirrors the app's types in src/types/workout.ts. Safe to run again: only creates what is missing.
--
--   ssh root@192.168.101.106 'mariadb run4fun' < db/schema.sql

SET NAMES utf8mb4;

-- A Run4fun user is a RoburformaAI account: the API identifies callers by their RoburformaAI key.
CREATE TABLE IF NOT EXISTS users (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  roburforma_user_id  VARCHAR(64)     NOT NULL,
  created_at          TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_roburforma (roburforma_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- AppSettings: one row per user.
CREATE TABLE IF NOT EXISTS settings (
  user_id                BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  weight_kg              DECIMAL(5,1)    NOT NULL DEFAULT 75.0,
  units                  ENUM('km','mi') NOT NULL DEFAULT 'km',
  weekly_goal_km         DECIMAL(6,1)    NOT NULL DEFAULT 20.0,
  voice_coach            BOOLEAN         NOT NULL DEFAULT TRUE,
  auto_pause             BOOLEAN         NOT NULL DEFAULT FALSE,
  keep_awake             BOOLEAN         NOT NULL DEFAULT TRUE,
  haptics                BOOLEAN         NOT NULL DEFAULT TRUE,
  theme                  ENUM('system','dark','light') NOT NULL DEFAULT 'system',
  age                    SMALLINT UNSIGNED NULL,
  max_heart_rate         SMALLINT UNSIGNED NULL,
  resting_heart_rate     SMALLINT UNSIGNED NULL,
  -- HeartRateProfile from RoburformaAI, kept for offline use.
  roburforma_heart_rate  JSON NULL CHECK (roburforma_heart_rate IS NULL OR JSON_VALID(roburforma_heart_rate)),
  -- Paired devices: { "id": "...", "name": "..." }.
  heart_rate_device      JSON NULL CHECK (heart_rate_device IS NULL OR JSON_VALID(heart_rate_device)),
  glasses_device         JSON NULL CHECK (glasses_device IS NULL OR JSON_VALID(glasses_device)),
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_settings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Workout (route and splits live in their own tables).
CREATE TABLE IF NOT EXISTS workouts (
  id                       VARCHAR(64)     NOT NULL PRIMARY KEY, -- the app's own workout id
  user_id                  BIGINT UNSIGNED NOT NULL,
  title                    VARCHAR(255)    NOT NULL,
  activity_type            ENUM('run','walk','cycle','trail') NOT NULL,
  started_at               DATETIME(3)     NOT NULL, -- UTC
  ended_at                 DATETIME(3)     NOT NULL, -- UTC
  duration_seconds         INT UNSIGNED    NOT NULL,
  distance_meters          DOUBLE          NOT NULL,
  avg_pace_seconds_per_km  DOUBLE          NULL,     -- null when distance is 0
  avg_speed_kmh            DOUBLE          NOT NULL,
  calories_estimate        INT UNSIGNED    NOT NULL,
  elevation_gain_meters    DOUBLE          NOT NULL DEFAULT 0,
  avg_heart_rate           SMALLINT UNSIGNED NULL,
  max_heart_rate           SMALLINT UNSIGNED NULL,
  avg_cadence              SMALLINT UNSIGNED NULL,
  notes                    TEXT            NULL,
  planned_session_id       VARCHAR(64)     NULL,     -- RoburformaAI planned session
  roburforma_synced_at     DATETIME(3)     NULL,     -- UTC
  created_at               TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at               TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_workouts_user_started (user_id, started_at),
  CONSTRAINT fk_workouts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- GeoPoint: one row per recorded GPS point, in recording order.
CREATE TABLE IF NOT EXISTS workout_points (
  workout_id     VARCHAR(64)  NOT NULL,
  seq            INT UNSIGNED NOT NULL,
  latitude       DOUBLE       NOT NULL,
  longitude      DOUBLE       NOT NULL,
  altitude       DOUBLE       NULL,
  accuracy       DOUBLE       NULL,
  speed          DOUBLE       NULL,  -- m/s
  recorded_at    DATETIME(3)  NOT NULL, -- UTC
  segment_start  BOOLEAN      NOT NULL DEFAULT FALSE, -- first point after a pause or GPS gap
  heart_rate     SMALLINT UNSIGNED NULL,
  cadence        SMALLINT UNSIGNED NULL, -- steps per minute
  PRIMARY KEY (workout_id, seq),
  CONSTRAINT fk_points_workout FOREIGN KEY (workout_id) REFERENCES workouts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- KilometerSplit.
CREATE TABLE IF NOT EXISTS workout_splits (
  workout_id           VARCHAR(64)       NOT NULL,
  kilometer            SMALLINT UNSIGNED NOT NULL,
  duration_seconds     INT UNSIGNED      NOT NULL,
  pace_seconds_per_km  DOUBLE            NOT NULL,
  PRIMARY KEY (workout_id, kilometer),
  CONSTRAINT fk_splits_workout FOREIGN KEY (workout_id) REFERENCES workouts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
