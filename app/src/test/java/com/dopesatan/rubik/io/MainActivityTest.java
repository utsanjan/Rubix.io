package com.dopesatan.rubik.io;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class MainActivityTest {
    @Test
    public void formatTime_formatsMinutesSecondsCentiseconds() {
        assertEquals("0:00.00", MainActivity.formatTime(0));
        assertEquals("0:01.23", MainActivity.formatTime(1234));
        assertEquals("1:05.37", MainActivity.formatTime(65379));
        assertEquals("12:00.00", MainActivity.formatTime(720000));
    }
}
