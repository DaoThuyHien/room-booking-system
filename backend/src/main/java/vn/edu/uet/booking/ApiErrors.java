package vn.edu.uet.booking;

import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.*;
import org.springframework.http.ResponseEntity;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.beans.TypeMismatchException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;

@RestControllerAdvice
public class ApiErrors {
    private static final Logger log=LoggerFactory.getLogger(ApiErrors.class);
    @ExceptionHandler(ApiException.class) ResponseEntity<?> business(ApiException e) {
        var body = new LinkedHashMap<String,Object>(Map.of("code",e.code(),"message",e.getMessage()));
        if (e.safeConfirmationAt()!=null) body.put("safeConfirmationAt",e.safeConfirmationAt());
        return ResponseEntity.status(e.status()).body(body);
    }
    @ExceptionHandler({MethodArgumentNotValidException.class,HttpMessageNotReadableException.class,IllegalArgumentException.class,TypeMismatchException.class,MissingServletRequestParameterException.class,HandlerMethodValidationException.class}) ResponseEntity<?> invalid(Exception e) { return ResponseEntity.badRequest().body(Map.of("code","INVALID_INPUT","message","Dữ liệu không hợp lệ. Vui lòng kiểm tra các trường thông tin và định dạng thời gian.")); }
    @ExceptionHandler(DataIntegrityViolationException.class) ResponseEntity<?> duplicate(DataIntegrityViolationException e) { log.warn("Database constraint rejected a conflicting operation",e);return ResponseEntity.status(409).body(Map.of("code","DATABASE_CONFLICT","message","Dữ liệu vừa thay đổi hoặc thao tác đã được xử lý. Vui lòng tải lại để kiểm tra kết quả.")); }
    @ExceptionHandler(Exception.class) ResponseEntity<?> error(Exception e) { log.error("Unexpected request error",e);return ResponseEntity.internalServerError().body(Map.of("code","INTERNAL_ERROR","message","Hệ thống chưa xác nhận thành công. Vui lòng kiểm tra lại kết quả trước khi thử lại.")); }
}
